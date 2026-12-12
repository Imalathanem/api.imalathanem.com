import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { isValidOpsKey } from './ops-key';
import { OPS_COOKIE, OpsSessionService } from './ops-session.service';

/**
 * Geçerli ops oturum çerezi ya da Bearer anahtar kabul edilir. Bearer;
 * curl ve duman testleri için açık kalır.
 */
@Injectable()
export class OpsAccessGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService,
    private readonly session: OpsSessionService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const http = context.switchToHttp();
    const request = http.getRequest<Request>();
    // Ops yanıtları kullanıcı verisi taşır; hiçbir ara katmanda önbelleğe alınmasın.
    http.getResponse<Response>().setHeader('Cache-Control', 'no-store');

    const cookies = request.cookies as Record<string, string> | undefined;
    if (this.session.isValid(cookies?.[OPS_COOKIE])) {
      return this.requireJsonWrites(request);
    }

    const match = /^Bearer ([a-f0-9]{64})$/.exec(
      request.headers.authorization ?? '',
    );
    if (isValidOpsKey(this.config, match?.[1])) return true;

    throw new UnauthorizedException('Operasyon oturumu geçersiz');
  }

  /** Çerezle yazma yalnız JSON ile: SameSite=Strict'e ikinci önlem. */
  private requireJsonWrites(request: Request): boolean {
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return true;
    if (!request.is('application/json')) {
      throw new UnauthorizedException('İçerik türü application/json olmalı');
    }
    return true;
  }
}
