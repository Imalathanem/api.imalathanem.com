import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ObjectId } from 'mongodb';
import { OrganizationsService } from '../../organizations/organizations.service';
import { SessionsService } from '../../sessions/sessions.service';
import { UsersService } from '../../users/users.service';
import { AccessTokenPayload, AuthenticatedUser } from '../types/auth.types';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly usersService: UsersService,
    private readonly sessionsService: SessionsService,
    private readonly organizationsService: OrganizationsService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
    });
  }

  async validate(payload: AccessTokenPayload): Promise<AuthenticatedUser> {
    if (
      !payload.sub ||
      !ObjectId.isValid(payload.sub) ||
      !payload.sid ||
      !ObjectId.isValid(payload.sid)
    ) {
      throw new UnauthorizedException('Geçersiz erişim tokenı');
    }

    const userId = new ObjectId(payload.sub);

    // Iptal edilen oturumun access tokeni suresini beklemeden duser.
    if (
      !(await this.sessionsService.isActive(new ObjectId(payload.sid), userId))
    ) {
      throw new UnauthorizedException('Oturum sonlandırılmış');
    }

    const user = await this.usersService.findById(userId);

    if (user.status === 'disabled') {
      throw new UnauthorizedException('Kullanıcı hesabı devre dışı');
    }

    const organization = await this.organizationsService.findById(
      user.organizationId,
    );
    if (organization.status === 'disabled') {
      throw new UnauthorizedException('Firma hesabı devre dışı');
    }

    const access =
      user.role === 'custom'
        ? await this.usersService.requireAccess(user)
        : undefined;

    return {
      ...(access && { permissions: access.permissions }),
      userId: user._id.toHexString(),
      sessionId: payload.sid,
      organizationId: user.organizationId.toHexString(),
      role: user.role,
    };
  }
}
