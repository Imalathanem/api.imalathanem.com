import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { randomBytes } from 'crypto';
import { ObjectId } from 'mongodb';
import { OrganizationsService } from '../organizations/organizations.service';
import { OrganizationDocument } from '../organizations/types/organization.types';
import { SessionsService } from '../sessions/sessions.service';
import { SessionMeta } from '../sessions/types/session.types';
import { UserDocument } from '../users/types/user.types';
import { UsersService } from '../users/users.service';
import { LoginDto } from './dto/login.dto';
import { hashPassword, verifyPassword } from './password-hash';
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
  dummyHashPromise ??= hashPassword(randomBytes(32).toString('hex'));
  return dummyHashPromise;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly configService: ConfigService,
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    private readonly organizationsService: OrganizationsService,
    private readonly sessionsService: SessionsService,
  ) {}

  async register(
    dto: RegisterDto,
    meta: SessionMeta,
  ): Promise<AuthSessionResponse> {
    const passwordHash = await hashPassword(dto.password);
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
        termsAcceptedAt: new Date(),
      });

      return this.startSession(user, organization, meta);
    } catch (error) {
      await this.organizationsService.deleteById(organization._id);
      throw error;
    }
  }

  async login(dto: LoginDto, meta: SessionMeta): Promise<AuthSessionResponse> {
    const user = await this.usersService.findLoginUser(dto);

    if (!user?.passwordHash) {
      await verifyPassword(await getDummyHash(), dto.password);
      throw new UnauthorizedException('Geçersiz giriş bilgileri');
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

    const isPasswordValid = await verifyPassword(
      user.passwordHash,
      dto.password,
    );

    if (!isPasswordValid) {
      await this.usersService.recordFailedLogin(user._id);
      throw new UnauthorizedException('Geçersiz giriş bilgileri');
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

    return this.startSession(user, organization, meta);
  }

  /** Refresh token doner; eski token bir daha kullanilamaz. */
  async refresh(
    refreshToken: string,
    meta: SessionMeta,
  ): Promise<AuthSessionResponse> {
    const { session, token } = await this.sessionsService.rotate(
      refreshToken,
      meta,
    );
    const user = await this.usersService.findById(session.userId);

    await this.ensureActiveUser(user);

    const organization = await this.organizationsService.findById(
      user.organizationId,
    );

    if (organization.status === 'disabled') {
      throw new ForbiddenException('Firma hesabı devre dışı');
    }

    return {
      user: this.usersService.toResponse(
        user,
        user.role === 'custom'
          ? await this.usersService.requireAccess(user)
          : undefined,
      ),
      organization: this.organizationsService.toResponse(organization),
      accessToken: this.createAccessToken(user, session._id),
      refreshToken: token,
    };
  }

  /** Cikis her zaman basarili gorunur; gecersiz token sessizce yok sayilir. */
  async logout(refreshToken: string | undefined): Promise<void> {
    if (refreshToken) {
      await this.sessionsService.revokeByToken(refreshToken);
    }
  }

  /**
   * Mevcut sifre yanlissa 400 (401 degil): panel 401'de oturumu yenilemeye
   * calisir, bu bir oturum sorunu degil. Degisince diger cihazlar kapanir.
   */
  async changePassword(
    authUser: AuthenticatedUser,
    currentPassword: string,
    newPassword: string,
  ): Promise<void> {
    const userId = new ObjectId(authUser.userId);
    const user = await this.usersService.findById(userId);

    if (
      !user.passwordHash ||
      !(await verifyPassword(user.passwordHash, currentPassword))
    ) {
      throw new BadRequestException('Mevcut şifre hatalı');
    }

    if (currentPassword === newPassword) {
      throw new BadRequestException('Yeni şifre mevcut şifreden farklı olmalı');
    }

    await this.usersService.setPassword(userId, newPassword);
    await this.sessionsService.revokeAll(
      userId,
      new ObjectId(authUser.sessionId),
      'password',
    );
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
      user: this.usersService.toResponse(
        user,
        user.role === 'custom'
          ? await this.usersService.requireAccess(user)
          : undefined,
      ),
      organization: this.organizationsService.toResponse(organization),
    };
  }

  private async startSession(
    user: UserDocument,
    organization: OrganizationDocument,
    meta: SessionMeta,
  ): Promise<AuthSessionResponse> {
    const access =
      user.role === 'custom'
        ? await this.usersService.requireAccess(user)
        : undefined;
    const { session, token } = await this.sessionsService.create(user, meta);

    return {
      user: this.usersService.toResponse(user, access),
      organization: this.organizationsService.toResponse(organization),
      accessToken: this.createAccessToken(user, session._id),
      refreshToken: token,
    };
  }

  private createAccessToken(user: UserDocument, sessionId: ObjectId): string {
    const payload: AccessTokenPayload = {
      sub: user._id.toHexString(),
      sid: sessionId.toHexString(),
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

  private async ensureActiveUser(user: UserDocument): Promise<void> {
    if (user.status === 'disabled') {
      throw new ForbiddenException('Kullanıcı hesabı devre dışı');
    }
  }
}
