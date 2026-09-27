import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { randomBytes } from 'crypto';
import { ObjectId } from 'mongodb';
import { OrganizationsService } from '../organizations/organizations.service';
import { OrganizationDocument } from '../organizations/types/organization.types';
import { UserDocument } from '../users/types/user.types';
import { UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import {
  AccessTokenPayload,
  AuthSessionResponse,
  AuthenticatedUser,
} from './types/auth.types';

/**
 * Kayitsiz e-postada da bir hash dogrulanir; boylece yanit suresi hesabin
 * var olup olmadigini ele vermez. Hash ilk kullanimda bir kez uretilir.
 */
let dummyHashPromise: Promise<string> | null = null;

function getDummyHash(): Promise<string> {
  dummyHashPromise ??= argon2.hash(randomBytes(32).toString('hex'));
  return dummyHashPromise;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    private readonly organizationsService: OrganizationsService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthSessionResponse> {
    const passwordHash = await argon2.hash(dto.password);
    const organization = await this.organizationsService.create(
      dto.organizationName,
    );

    try {
      const user = await this.usersService.create({
        organizationId: organization._id,
        email: dto.email,
        passwordHash,
        name: dto.name,
        phone: dto.phone,
        role: 'owner',
      });

      return this.buildSessionResponse(user, organization);
    } catch (error) {
      await this.organizationsService.deleteById(organization._id);
      throw error;
    }
  }

  async login(dto: LoginDto): Promise<AuthSessionResponse> {
    const user = await this.usersService.findByEmail(dto.email);

    if (!user) {
      await argon2.verify(await getDummyHash(), dto.password);
      throw new UnauthorizedException('Geçersiz e-posta veya şifre');
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const minutes = Math.ceil(
        (user.lockedUntil.getTime() - Date.now()) / 60_000,
      );
      throw new HttpException(
        `Çok fazla hatalı deneme. ${minutes} dakika sonra tekrar deneyin.`,
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const isPasswordValid = await argon2.verify(
      user.passwordHash,
      dto.password,
    );

    if (!isPasswordValid) {
      await this.usersService.recordFailedLogin(user._id);
      throw new UnauthorizedException('Geçersiz e-posta veya şifre');
    }

    if (user.failedLoginCount || user.lockedUntil) {
      await this.usersService.resetFailedLogins(user._id);
    }

    // Hesap durumu yalnizca sifreyi bilen kisiye soylenir.
    await this.ensureActiveUser(user);

    const organization = await this.organizationsService.findById(
      user.organizationId,
    );

    if (organization.status === 'disabled') {
      throw new ForbiddenException('Firma hesabı devre dışı');
    }

    return this.buildSessionResponse(user, organization);
  }

  async refresh(refreshToken: string): Promise<AuthSessionResponse> {
    const userId = this.parseRefreshToken(refreshToken);
    const user = await this.usersService.findById(userId);

    await this.ensureActiveUser(user);

    if (!user.refreshTokenHash || !user.refreshTokenExpiresAt) {
      throw new UnauthorizedException('Geçersiz veya süresi dolmuş oturum');
    }

    if (user.refreshTokenExpiresAt.getTime() < Date.now()) {
      throw new UnauthorizedException('Geçersiz veya süresi dolmuş oturum');
    }

    const isRefreshTokenValid = await argon2.verify(
      user.refreshTokenHash,
      refreshToken,
    );

    if (!isRefreshTokenValid) {
      throw new UnauthorizedException('Geçersiz veya süresi dolmuş oturum');
    }

    const organization = await this.organizationsService.findById(
      user.organizationId,
    );

    if (organization.status === 'disabled') {
      throw new ForbiddenException('Firma hesabı devre dışı');
    }

    return this.buildSessionResponse(user, organization);
  }

  async logout(refreshToken: string): Promise<void> {
    try {
      const userId = this.parseRefreshToken(refreshToken);
      const user = await this.usersService.findById(userId);

      if (!user.refreshTokenHash) {
        return;
      }

      const isRefreshTokenValid = await argon2.verify(
        user.refreshTokenHash,
        refreshToken,
      );

      if (!isRefreshTokenValid) {
        return;
      }

      await this.usersService.updateRefreshToken(user._id, null, null);
    } catch {
      return;
    }
  }

  async getProfile(authUser: AuthenticatedUser) {
    const user = await this.usersService.findById(
      new ObjectId(authUser.userId),
    );
    const organization = await this.organizationsService.findById(
      user.organizationId,
    );

    await this.ensureActiveUser(user);

    if (organization.status === 'disabled') {
      throw new ForbiddenException('Firma hesabı devre dışı');
    }

    return {
      user: this.usersService.toResponse(user),
      organization: this.organizationsService.toResponse(organization),
    };
  }

  private async buildSessionResponse(
    user: UserDocument,
    organization: OrganizationDocument,
  ): Promise<AuthSessionResponse> {
    const accessToken = this.createAccessToken(user);
    const refreshToken = await this.createRefreshToken(user);

    return {
      user: this.usersService.toResponse(user),
      organization: this.organizationsService.toResponse(organization),
      accessToken,
      refreshToken,
    };
  }

  private createAccessToken(user: UserDocument): string {
    const payload: AccessTokenPayload = {
      sub: user._id.toHexString(),
      organizationId: user.organizationId.toHexString(),
      role: user.role,
    };

    const expiresIn = (this.configService.get<string>('JWT_ACCESS_EXPIRES') ??
      '15m') as `${number}m`;

    return this.jwtService.sign(payload, {
      secret: this.configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
      expiresIn,
    });
  }

  private async createRefreshToken(user: UserDocument): Promise<string> {
    const refreshToken = `${user._id.toHexString()}.${randomBytes(32).toString('hex')}`;
    const refreshTokenHash = await argon2.hash(refreshToken);
    const refreshTokenExpiresAt = this.getRefreshTokenExpiryDate();

    await this.usersService.updateRefreshToken(
      user._id,
      refreshTokenHash,
      refreshTokenExpiresAt,
    );

    return refreshToken;
  }

  private parseRefreshToken(refreshToken: string): ObjectId {
    const [userId] = refreshToken.split('.');

    if (!userId || !ObjectId.isValid(userId)) {
      throw new UnauthorizedException('Geçersiz veya süresi dolmuş oturum');
    }

    return new ObjectId(userId);
  }

  private getRefreshTokenExpiryDate(): Date {
    const expiresIn =
      this.configService.get<string>('JWT_REFRESH_EXPIRES') ?? '7d';
    const days = Number.parseInt(expiresIn.replace('d', ''), 10);

    if (Number.isNaN(days)) {
      return new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    }

    return new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  }

  private async ensureActiveUser(user: UserDocument): Promise<void> {
    if (user.status === 'disabled') {
      throw new ForbiddenException('Kullanıcı hesabı devre dışı');
    }
  }
}
