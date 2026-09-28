import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import { SESSIONS_COLLECTION } from './documents/session.document';
import {
  SessionDocument,
  SessionMeta,
  SessionResponse,
  SessionRevokeReason,
} from './types/session.types';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Ayni cerezi paylasan iki sekme ayni anda yenilerse ikincisi eski tokeni
 * gonderir. Bu pencerede tekrar kullanim hirsizlik sayilmaz.
 */
export const REFRESH_REUSE_GRACE_MS = 30_000;

/** Kullanildikca uzayan oturum en fazla bu kadar yasar; sonra yeniden giris. */
export const SESSION_ABSOLUTE_MS = 30 * DAY_MS;

const INVALID_SESSION = 'Geçersiz veya süresi dolmuş oturum';

@Injectable()
export class SessionsService {
  constructor(
    private readonly databaseService: DatabaseService,
    private readonly configService: ConfigService,
  ) {}

  private collection() {
    return this.databaseService
      .getCatalogDb()
      .collection<SessionDocument>(SESSIONS_COLLECTION);
  }

  /** Testlerde zamani ilerletmek icin ayri durur. */
  now(): Date {
    return new Date();
  }

  /** Hareketsiz kalan oturumun omru (JWT_REFRESH_EXPIRES, gun cinsinden). */
  idleMs(): number {
    const raw = this.configService.get<string>('JWT_REFRESH_EXPIRES') ?? '7d';
    const days = Number.parseInt(raw.replace('d', ''), 10);
    return (Number.isNaN(days) ? 7 : days) * DAY_MS;
  }

  async create(
    user: { _id: ObjectId; organizationId: ObjectId },
    meta: SessionMeta,
  ): Promise<{ session: SessionDocument; token: string }> {
    const now = this.now();
    const secret = this.newSecret();
    const session: SessionDocument = {
      _id: new ObjectId(),
      userId: user._id,
      organizationId: user.organizationId,
      tokenHash: this.hash(secret),
      previousTokenHash: null,
      rotatedAt: null,
      userAgent: meta.userAgent.slice(0, 255),
      ip: meta.ip.slice(0, 64),
      createdAt: now,
      lastUsedAt: now,
      expiresAt: this.nextExpiry(now, now),
      revokedAt: null,
      revokeReason: null,
    };

    await this.collection().insertOne(session);

    return { session, token: this.format(session._id, secret) };
  }

  /**
   * Refresh tokeni dogrular ve yenisiyle degistirir. Bir onceki token
   * tolerans disinda gelirse oturum iptal edilir: ya calindi ya da
   * calinan kopya once kullanildi, iki durumda da oturum guvenilmez.
   */
  async rotate(
    token: string,
    meta: SessionMeta,
  ): Promise<{ session: SessionDocument; token: string }> {
    const parsed = this.parse(token);
    const session = await this.collection().findOne({ _id: parsed.id });
    const now = this.now();

    if (
      !session ||
      session.revokedAt ||
      session.expiresAt.getTime() <= now.getTime()
    ) {
      throw new UnauthorizedException(INVALID_SESSION);
    }

    const presented = this.hash(parsed.secret);
    const isCurrent = this.safeEqual(presented, session.tokenHash);
    const isPrevious =
      session.previousTokenHash !== null &&
      this.safeEqual(presented, session.previousTokenHash);

    if (!isCurrent && !isPrevious) {
      // Rastgele deneme oturumu dusurmesin: yalnizca reddet.
      throw new UnauthorizedException(INVALID_SESSION);
    }

    if (isPrevious) {
      const rotatedAt = session.rotatedAt?.getTime() ?? 0;

      if (now.getTime() - rotatedAt > REFRESH_REUSE_GRACE_MS) {
        await this.markRevoked({ _id: session._id }, 'reuse');
        throw new UnauthorizedException(INVALID_SESSION);
      }
    }

    const secret = this.newSecret();
    const update = {
      tokenHash: this.hash(secret),
      // Tolerans icindeki tekrar, onceki ozeti ezmesin.
      previousTokenHash: isCurrent ? presented : session.previousTokenHash,
      rotatedAt: isCurrent ? now : session.rotatedAt,
      userAgent: meta.userAgent.slice(0, 255),
      ip: meta.ip.slice(0, 64),
      lastUsedAt: now,
      expiresAt: this.nextExpiry(session.createdAt, now),
    };

    const updated = await this.collection().findOneAndUpdate(
      { _id: session._id, tokenHash: session.tokenHash, revokedAt: null },
      { $set: update },
      { returnDocument: 'after' },
    );

    if (!updated) {
      // Esi zamanli baska bir yenileme kazandi; istemci tekrar denesin.
      throw new UnauthorizedException(INVALID_SESSION);
    }

    return { session: updated, token: this.format(session._id, secret) };
  }

  /**
   * Cikis: yalnizca tokeni bilen kapatabilir. Tolerans icindeki onceki
   * token da kabul edilir (cikis ile esi zamanli bir yenileme olabilir).
   */
  async revokeByToken(token: string): Promise<boolean> {
    let parsed: { id: ObjectId; secret: string };
    try {
      parsed = this.parse(token);
    } catch {
      return false;
    }

    const session = await this.collection().findOne({ _id: parsed.id });
    if (!session) {
      return false;
    }

    const presented = this.hash(parsed.secret);
    const matches =
      this.safeEqual(presented, session.tokenHash) ||
      (session.previousTokenHash !== null &&
        this.safeEqual(presented, session.previousTokenHash));

    return matches ? this.markRevoked({ _id: session._id }, 'logout') : false;
  }

  async isActive(sessionId: ObjectId, userId: ObjectId): Promise<boolean> {
    const session = await this.collection().findOne(
      {
        _id: sessionId,
        userId,
        revokedAt: null,
        expiresAt: { $gt: this.now() },
      },
      { projection: { _id: 1 } },
    );

    return session !== null;
  }

  async listActive(userId: ObjectId): Promise<SessionDocument[]> {
    return this.collection()
      .find({ userId, revokedAt: null, expiresAt: { $gt: this.now() } })
      .sort({ lastUsedAt: -1 })
      .toArray();
  }

  /** Yalnizca kullanicinin kendi oturumu; baskasininki sessizce yok sayilir. */
  async revoke(
    userId: ObjectId,
    sessionId: ObjectId,
    reason: SessionRevokeReason = 'user',
  ): Promise<boolean> {
    return this.markRevoked({ _id: sessionId, userId }, reason);
  }

  async revokeAll(
    userId: ObjectId,
    exceptSessionId?: ObjectId,
    reason: SessionRevokeReason = 'user',
  ): Promise<void> {
    await this.collection().updateMany(
      {
        userId,
        revokedAt: null,
        ...(exceptSessionId ? { _id: { $ne: exceptSessionId } } : {}),
      },
      { $set: { revokedAt: this.now(), revokeReason: reason } },
    );
  }

  /**
   * Bildirim anahtari mevcut oturuma yazilir. Ayni anahtar baska oturumda
   * varsa oradan kaldirilir: telefon el degistirdiyse eski kullaniciya gitmesin.
   */
  async setPushToken(
    sessionId: ObjectId,
    userId: ObjectId,
    token: string,
    platform: 'ios' | 'android',
  ): Promise<void> {
    await this.collection().updateMany(
      { pushToken: token, _id: { $ne: sessionId } },
      { $set: { pushToken: null, pushPlatform: null } },
    );
    await this.collection().updateOne(
      { _id: sessionId, userId },
      { $set: { pushToken: token, pushPlatform: platform } },
    );
  }

  async clearPushToken(sessionId: ObjectId, userId: ObjectId): Promise<void> {
    await this.collection().updateOne(
      { _id: sessionId, userId },
      { $set: { pushToken: null, pushPlatform: null } },
    );
  }

  /** Yalnizca acik (iptal edilmemis, suresi dolmamis) oturumlarin anahtarlari. */
  async activePushTokens(
    userIds: ObjectId[],
  ): Promise<Array<{ token: string; userId: ObjectId }>> {
    if (userIds.length === 0) {
      return [];
    }

    const rows = await this.collection()
      .find(
        {
          userId: { $in: userIds },
          revokedAt: null,
          expiresAt: { $gt: this.now() },
          pushToken: { $type: 'string' },
        },
        { projection: { pushToken: 1, userId: 1 } },
      )
      .toArray();

    return rows.map((row) => ({
      token: row.pushToken as string,
      userId: row.userId,
    }));
  }

  /** Expo'nun gecersiz dedigi anahtarlar (uygulama silinmis vb.). */
  async removePushTokens(tokens: string[]): Promise<void> {
    if (tokens.length === 0) {
      return;
    }

    await this.collection().updateMany(
      { pushToken: { $in: tokens } },
      { $set: { pushToken: null, pushPlatform: null } },
    );
  }

  toResponse(
    session: SessionDocument,
    currentSessionId: string | null,
  ): SessionResponse {
    const id = session._id.toHexString();

    return {
      id,
      userAgent: session.userAgent,
      ip: session.ip,
      createdAt: session.createdAt.toISOString(),
      lastUsedAt: session.lastUsedAt.toISOString(),
      current: id === currentSessionId,
    };
  }

  private async markRevoked(
    filter: { _id: ObjectId; userId?: ObjectId },
    reason: SessionRevokeReason,
  ): Promise<boolean> {
    const result = await this.collection().updateOne(
      { ...filter, revokedAt: null },
      { $set: { revokedAt: this.now(), revokeReason: reason } },
    );

    return result.modifiedCount > 0;
  }

  private nextExpiry(createdAt: Date, now: Date): Date {
    return new Date(
      Math.min(
        now.getTime() + this.idleMs(),
        createdAt.getTime() + SESSION_ABSOLUTE_MS,
      ),
    );
  }

  private parse(token: string): { id: ObjectId; secret: string } {
    const [id, secret, ...rest] = (token ?? '').split('.');

    if (!id || !secret || rest.length > 0 || !ObjectId.isValid(id)) {
      throw new UnauthorizedException(INVALID_SESSION);
    }

    return { id: new ObjectId(id), secret };
  }

  private format(id: ObjectId, secret: string): string {
    return `${id.toHexString()}.${secret}`;
  }

  private newSecret(): string {
    return randomBytes(32).toString('hex');
  }

  private hash(secret: string): string {
    return createHash('sha256').update(secret).digest('hex');
  }

  private safeEqual(a: string, b: string): boolean {
    const left = Buffer.from(a, 'hex');
    const right = Buffer.from(b, 'hex');
    return left.length === right.length && timingSafeEqual(left, right);
  }
}
