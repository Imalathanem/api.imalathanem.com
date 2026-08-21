import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ObjectId } from 'mongodb';
import { UsersService } from '../../users/users.service';
import { AccessTokenPayload, AuthenticatedUser } from '../types/auth.types';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    private readonly usersService: UsersService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_ACCESS_SECRET'),
    });
  }

  async validate(payload: AccessTokenPayload): Promise<AuthenticatedUser> {
    if (!payload.sub || !ObjectId.isValid(payload.sub)) {
      throw new UnauthorizedException('Geçersiz erişim tokenı');
    }

    const user = await this.usersService.findById(new ObjectId(payload.sub));

    if (user.status === 'disabled') {
      throw new UnauthorizedException('Kullanıcı hesabı devre dışı');
    }

    return {
      userId: user._id.toHexString(),
      organizationId: user.organizationId.toHexString(),
      role: user.role,
    };
  }
}
