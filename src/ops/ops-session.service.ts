import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { CookieOptions, Response } from 'express';

export const OPS_COOKIE = 'imalathanem_ops';
const OPS_SESSION_SECONDS = 12 * 60 * 60;

/**
 * Ops oturumu: anahtar bir kez doğrulanır, sonrası imzalı httpOnly çerezle
 * yürür. Anahtar tarayıcıda saklanmaz. Token durumsuzdur; OPS_SESSION_SECRET
 * değiştirilince tüm oturumlar düşer.
 */
@Injectable()
export class OpsSessionService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  private secret(): string | undefined {
    return this.config.get<string>('OPS_SESSION_SECRET') || undefined;
  }

  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.config.get<string>('NODE_ENV') === 'production',
      sameSite: 'strict',
      path: '/api/ops',
    };
  }

  /** Secret tanımlı değilse oturum açılamaz; guard yalnız Bearer kabul eder. */
  start(response: Response): boolean {
    const secret = this.secret();
    if (!secret) return false;
    const token = this.jwt.sign(
      { typ: 'ops' },
      { secret, expiresIn: OPS_SESSION_SECONDS },
    );
    response.cookie(OPS_COOKIE, token, {
      ...this.cookieOptions(),
      maxAge: OPS_SESSION_SECONDS * 1000,
    });
    return true;
  }

  end(response: Response): void {
    response.clearCookie(OPS_COOKIE, this.cookieOptions());
  }

  isValid(token: string | undefined): boolean {
    const secret = this.secret();
    if (!secret || !token) return false;
    try {
      const payload = this.jwt.verify<{ typ?: string }>(token, { secret });
      return payload.typ === 'ops';
    } catch {
      return false;
    }
  }
}
