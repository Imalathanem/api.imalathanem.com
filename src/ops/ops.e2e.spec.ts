import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { configureApp } from '../app.setup';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import { OpsModule } from './ops.module';

/** Ops girişi: anahtar bir kez, sonrası httpOnly çerez; kullanıcı yönetimi ve silme güvenceleri. */
describe('Ops oturumu ve kullanıcı yönetimi (HTTP)', () => {
  jest.setTimeout(120_000);

  const opsKey = 'cd'.repeat(32);
  let mongo: TestMongo;
  let app: INestApplication;
  let counter = 0;

  beforeAll(async () => {
    mongo = await startTestMongo();
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [
            () => ({
              MONGODB_URI: mongo.getUri(),
              MONGODB_CATALOG_DB: uniqueDbName(),
              JWT_ACCESS_SECRET: 'test-access-secret',
              OPS_ACCESS_KEY: opsKey,
              OPS_SESSION_SECRET: 'x'.repeat(48),
              NODE_ENV: 'test',
            }),
          ],
        }),
        DatabaseModule,
        AuthModule,
        OpsModule,
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await mongo?.stop();
  });

  const server = () => app.getHttpServer();

  const register = async () => {
    counter += 1;
    const response = await request(server())
      .post('/auth/register')
      .send({
        organizationName: `Atolye ${counter}`,
        name: 'Ali Usta',
        email: `ali${counter}@ornek.com`,
        phone: '5551112233',
        password: 'Sifre1234',
        acceptTerms: true,
      })
      .expect(201);
    return response.body as { accessToken: string; user: { id: string } };
  };

  const openSession = async () => {
    const response = await request(server())
      .post('/ops/session')
      .send({ key: opsKey })
      .expect(200);
    const cookies = response.headers['set-cookie'] as unknown as string[];
    expect(cookies[0]).toMatch(/HttpOnly/i);
    expect(cookies[0]).toMatch(/SameSite=Strict/i);
    return cookies[0].split(';')[0];
  };

  it('yanlış anahtarı reddeder, çerezsiz isteği 401 yapar', async () => {
    await request(server())
      .post('/ops/session')
      .send({ key: 'ef'.repeat(32) })
      .expect(401);
    await request(server()).get('/ops/users').expect(401);
  });

  it('çerezle okur; çerezle yazma yalnız JSON kabul eder', async () => {
    const cookie = await openSession();
    await request(server()).get('/ops/users').set('Cookie', cookie).expect(200);
    await request(server())
      .patch('/ops/users/000000000000000000000000/status')
      .set('Cookie', cookie)
      .set('Content-Type', 'text/plain')
      .send('{"status":"disabled"}')
      .expect(401);
  });

  it('firma sahibi ops üzerinden silinemez ve pasife alınamaz', async () => {
    const cookie = await openSession();
    const owner = await register();

    await request(server())
      .delete(`/ops/users/${owner.user.id}`)
      .set('Cookie', cookie)
      .send({ confirm: 'x' })
      .expect(409);
    await request(server())
      .patch(`/ops/users/${owner.user.id}/status`)
      .set('Cookie', cookie)
      .send({ status: 'disabled' })
      .expect(409);
  });

  it('üyeyi pasife alıp aktifleştirir, yanlış onayla silmez, doğru onayla siler; hepsi denetim kaydına düşer', async () => {
    const cookie = await openSession();
    const owner = await register();
    await request(server())
      .patch('/organizations/me/process-steps')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ steps: ['olcu', 'teklif', 'imalat', 'teslimat', 'montaj'] })
      .expect(200);
    const member = await request(server())
      .post('/users')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Veli Usta', email: 'veli@ornek.com', role: 'usta' })
      .expect(201);
    const id = (member.body as { id: string }).id;
    const statusOf = async () => {
      const list = await request(server())
        .get('/ops/users')
        .query({ search: 'veli@ornek.com' })
        .set('Cookie', cookie)
        .expect(200);
      return (
        list.body as { items: { id: string; status: string }[] }
      ).items.find((item) => item.id === id)?.status;
    };

    await request(server())
      .patch(`/ops/users/${id}/status`)
      .set('Cookie', cookie)
      .send({ status: 'disabled' })
      .expect(200);
    expect(await statusOf()).toBe('disabled');
    await request(server())
      .patch(`/ops/users/${id}/status`)
      .set('Cookie', cookie)
      .send({ status: 'active' })
      .expect(200);
    expect(await statusOf()).toBe('active');

    await request(server())
      .delete(`/ops/users/${id}`)
      .set('Cookie', cookie)
      .send({ confirm: 'yanlis@ornek.com' })
      .expect(400);
    expect(await statusOf()).toBe('active');
    await request(server())
      .delete(`/ops/users/${id}`)
      .set('Cookie', cookie)
      .send({ confirm: 'veli@ornek.com' })
      .expect(200);
    expect(await statusOf()).toBeUndefined();

    const audit = await request(server())
      .get('/ops/audit')
      .set('Cookie', cookie)
      .expect(200);
    const actions = (audit.body as { items: { action: string }[] }).items.map(
      (item) => item.action,
    );
    expect(actions).toEqual(
      expect.arrayContaining(['login', 'user_status', 'user_delete']),
    );
  });
  it('analitik, sistem, canlı kişi ve aktivite uç noktaları çalışır', async () => {
    const cookie = await openSession();
    const owner = await register();
    await request(server())
      .get('/auth/me')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const get = (path: string) =>
      request(server()).get(path).set('Cookie', cookie).expect(200);

    const overview = (await get('/ops/overview')).body as {
      organizations: { total: number };
      days: unknown[];
    };
    expect(overview.organizations.total).toBeGreaterThan(0);
    expect(overview.days).toHaveLength(30);

    const system = (await get('/ops/system')).body as {
      database: { pingMs: number };
    };
    expect(system.database.pingMs).toBeGreaterThanOrEqual(0);

    const live = (await get('/ops/live')).body as {
      items: { userId: string | null; organizationName: string | null }[];
    };
    expect(live.items.some((item) => item.userId === owner.user.id)).toBe(true);

    const activity = (await get('/ops/activity')).body as { items: unknown[] };
    expect(Array.isArray(activity.items)).toBe(true);
  });
});
