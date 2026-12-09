import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { timingSafeEqual } from 'node:crypto';

@Injectable()
export class OpsAccessGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const key = this.config.get<string>('OPS_ACCESS_KEY');
    const authorization = context
      .switchToHttp()
      .getRequest<{ headers: { authorization?: string } }>()
      .headers.authorization;
    const match = /^Bearer ([a-f0-9]{64})$/.exec(authorization ?? '');
    if (
      !key ||
      !/^[a-f0-9]{64}$/.test(key) ||
      !match ||
      !timingSafeEqual(Buffer.from(key, 'hex'), Buffer.from(match[1], 'hex'))
    ) {
      throw new UnauthorizedException('Operasyon anahtarı geçersiz');
    }
    return true;
  }
}
