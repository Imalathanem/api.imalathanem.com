import { ConfigService } from '@nestjs/config';
import { CookieOptions, Request, Response } from 'express';
import { SessionMeta } from '../sessions/types/session.types';

export const REFRESH_COOKIE = 'imalathanem_rt';

/**
 * Tarayici disi istemciler (mobil) cerez tutamaz; bu basligi gonderirse
 * refresh token yanit govdesinde doner ve istekte govdeden okunur.
 */
export const AUTH_TRANSPORT_HEADER = 'x-auth-transport';

export function wantsBodyTransport(request: Request): boolean {
  return request.headers[AUTH_TRANSPORT_HEADER] === 'body';
}

/**
 * httpOnly: betik okuyamaz (XSS tokeni calamaz). SameSite=Strict: baska
 * siteden gelen istekte gonderilmez (CSRF). Secure: production'da yalnizca HTTPS.
 */
function cookieOptions(config: ConfigService): CookieOptions {
  return {
    httpOnly: true,
    secure: config.get<string>('NODE_ENV') === 'production',
    sameSite: 'strict',
    path: config.get<string>('REFRESH_COOKIE_PATH') ?? '/',
  };
}

export function setRefreshCookie(
  response: Response,
  config: ConfigService,
  token: string,
  maxAgeMs: number,
): void {
  response.cookie(REFRESH_COOKIE, token, {
    ...cookieOptions(config),
    maxAge: maxAgeMs,
  });
}

export function clearRefreshCookie(
  response: Response,
  config: ConfigService,
): void {
  response.clearCookie(REFRESH_COOKIE, cookieOptions(config));
}

export function readRefreshCookie(request: Request): string | undefined {
  const value = (request.cookies as Record<string, unknown> | undefined)?.[
    REFRESH_COOKIE
  ];
  return typeof value === 'string' && value ? value : undefined;
}

export function sessionMetaOf(request: Request): SessionMeta {
  const userAgent = request.headers['user-agent'];

  return {
    userAgent: typeof userAgent === 'string' ? userAgent : '',
    ip: request.ip ?? '',
  };
}
