import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { Db, MongoClient, ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import { SESSIONS_COLLECTION } from './documents/session.document';
import {
  REFRESH_REUSE_GRACE_MS,
  SESSION_ABSOLUTE_MS,
  SessionsService,
} from './sessions.service';
import { SessionDocument } from './types/session.types';

/**
 * Cihaz basina oturum: refresh token her kullanimda doner, eski token
 * tekrar gelirse (calinmis olabilir) oturum iptal edilir. Ayni anda iki
 * sekmenin yenilemesi kisa bir tolerans penceresiyle kullaniciyi atmaz.
 */
describe('SessionsService', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let client: MongoClient;
  let db: Db;
  let service: SessionsService;
  let now: Date;

  const meta = { userAgent: 'Mozilla/5.0 Chrome', ip: '10.0.0.1' };
  const user = () => ({
    _id: new ObjectId(),
    organizationId: new ObjectId(),
  });

  const advance = (ms: number) => {
    now = new Date(now.getTime() + ms);
  };

  const read = (id: ObjectId) =>
    db.collection<SessionDocument>(SESSIONS_COLLECTION).findOne({ _id: id });

  beforeAll(async () => {
    mongo = await startTestMongo();
    client = await MongoClient.connect(mongo.getUri());
    db = client.db(uniqueDbName());
  });

  afterAll(async () => {
    await client?.close();
    await mongo?.stop();
  });

  beforeEach(async () => {
    await db.collection(SESSIONS_COLLECTION).deleteMany({});
    now = new Date('2026-09-01T10:00:00Z');
    service = new SessionsService(
      { getCatalogDb: () => db } as unknown as DatabaseService,
      new ConfigService({ JWT_REFRESH_EXPIRES: '7d' }),
    );
    jest.spyOn(service, 'now').mockImplementation(() => now);
  });

  it('olusturulan token ile yenileme yeni token verir', async () => {
    const created = await service.create(user(), meta);

    const rotated = await service.rotate(created.token, meta);

    expect(rotated.session._id.equals(created.session._id)).toBe(true);
    expect(rotated.token).not.toBe(created.token);
    expect(rotated.token.startsWith(created.session._id.toHexString())).toBe(
      true,
    );
  });

  it('tokenin kendisi saklanmaz', async () => {
    const created = await service.create(user(), meta);
    const stored = await read(created.session._id);

    expect(JSON.stringify(stored)).not.toContain(created.token.split('.')[1]);
  });

  it('eski token tolerans icinde tekrar gelirse yine yeni token verir', async () => {
    const created = await service.create(user(), meta);
    await service.rotate(created.token, meta);
    advance(REFRESH_REUSE_GRACE_MS - 1_000);

    const again = await service.rotate(created.token, meta);

    expect(again.token).toBeDefined();
    expect((await read(created.session._id))?.revokedAt).toBeNull();
  });

  it('eski token tolerans disinda gelirse oturumu iptal eder', async () => {
    const created = await service.create(user(), meta);
    const rotated = await service.rotate(created.token, meta);
    advance(REFRESH_REUSE_GRACE_MS + 1_000);

    await expect(service.rotate(created.token, meta)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    const stored = await read(created.session._id);
    expect(stored?.revokedAt).not.toBeNull();
    expect(stored?.revokeReason).toBe('reuse');
    // Gecerli token da artik ise yaramaz.
    await expect(service.rotate(rotated.token, meta)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('yanlis sirli token oturumu iptal etmez', async () => {
    const created = await service.create(user(), meta);
    const forged = `${created.session._id.toHexString()}.${'0'.repeat(64)}`;

    await expect(service.rotate(forged, meta)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect((await read(created.session._id))?.revokedAt).toBeNull();
    await expect(service.rotate(created.token, meta)).resolves.toBeDefined();
  });

  it.each(['', 'bozuk', 'abc.def', `${new ObjectId().toHexString()}.x`])(
    'bicimsiz veya bilinmeyen token reddedilir: %p',
    async (token) => {
      await expect(service.rotate(token, meta)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    },
  );

  it('suresi dolan oturum yenilenemez', async () => {
    const created = await service.create(user(), meta);
    advance(8 * 24 * 60 * 60 * 1000);

    await expect(service.rotate(created.token, meta)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('kullanildikca sure uzar ama mutlak sinirı gecmez', async () => {
    let { token, session } = await service.create(user(), meta);

    for (let day = 0; day < 40; day += 1) {
      advance(24 * 60 * 60 * 1000);
      try {
        ({ token, session } = await service.rotate(token, meta));
      } catch {
        break;
      }
    }

    expect(session.expiresAt.getTime()).toBeLessThanOrEqual(
      session.createdAt.getTime() + SESSION_ABSOLUTE_MS,
    );
    await expect(service.rotate(token, meta)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('iptal edilen oturum aktif sayilmaz ve yenilenemez', async () => {
    const owner = user();
    const created = await service.create(owner, meta);

    await service.revoke(owner._id, created.session._id);

    expect(await service.isActive(created.session._id, owner._id)).toBe(false);
    await expect(service.rotate(created.token, meta)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('cikis dogru tokenla oturumu kapatir', async () => {
    const created = await service.create(user(), meta);

    expect(await service.revokeByToken(created.token)).toBe(true);

    const stored = await read(created.session._id);
    expect(stored?.revokeReason).toBe('logout');
    expect(stored?.userAgent).toBe(meta.userAgent);
  });

  it('cikis sahte tokenla oturumu kapatmaz', async () => {
    const created = await service.create(user(), meta);
    const forged = `${created.session._id.toHexString()}.${'0'.repeat(64)}`;

    expect(await service.revokeByToken(forged)).toBe(false);
    expect(await service.revokeByToken('bozuk')).toBe(false);
    expect((await read(created.session._id))?.revokedAt).toBeNull();
  });

  it('baskasinin oturumu iptal edilemez', async () => {
    const created = await service.create(user(), meta);

    await service.revoke(new ObjectId(), created.session._id);

    expect((await read(created.session._id))?.revokedAt).toBeNull();
  });

  it('digerlerinden cikis mevcut oturumu korur', async () => {
    const owner = user();
    const current = await service.create(owner, meta);
    await service.create(owner, meta);
    await service.create(owner, meta);
    const stranger = await service.create(user(), meta);

    await service.revokeAll(owner._id, current.session._id);

    const active = await service.listActive(owner._id);
    expect(active.map((s) => s._id.toHexString())).toEqual([
      current.session._id.toHexString(),
    ]);
    expect(
      await service.isActive(stranger.session._id, stranger.session.userId),
    ).toBe(true);
  });

  it('isActive baska kullanicinin oturumunu kabul etmez', async () => {
    const created = await service.create(user(), meta);

    expect(await service.isActive(created.session._id, new ObjectId())).toBe(
      false,
    );
  });
});
