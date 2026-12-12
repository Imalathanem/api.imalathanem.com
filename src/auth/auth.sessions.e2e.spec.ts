import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  startTestMongo,
  TestMongo,
  uniqueDbName,
} from '../test-utils/test-mongo';
import * as request from 'supertest';
import { configureApp } from '../app.setup';
import { DatabaseModule } from '../database/database.module';
import { OpsModule } from '../ops/ops.module';
import { AuthModule } from './auth.module';
import { REFRESH_COOKIE } from './refresh-cookie';

/**
 * Oturum akisinin HTTP ucundan dogrulamasi: tarayicida refresh token
 * yalnizca httpOnly cerezde, mobilde govdede; cikis ve iptal access
 * tokeni da hemen gecersiz kilar.
 */
describe('Auth oturum akisi (HTTP)', () => {
  jest.setTimeout(120_000);

  let mongo: TestMongo;
  let app: INestApplication;
  let counter = 0;
  const opsKey = 'ab'.repeat(32);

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

  const register = (headers: Record<string, string> = {}) => {
    counter += 1;
    return request(server())
      .post('/auth/register')
      .set(headers)
      .send({
        organizationName: `Atolye ${counter}`,
        name: 'Ali Usta',
        email: `ali${counter}@ornek.com`,
        phone: '5551112233',
        password: 'Sifre1234',
        acceptTerms: true,
      })
      .expect(201);
  };

  const refreshCookieOf = (response: request.Response): string => {
    const raw = response.headers['set-cookie'] as unknown as
      string[] | undefined;
    const cookie = raw?.find((c) => c.startsWith(`${REFRESH_COOKIE}=`));
    if (!cookie) {
      throw new Error('refresh cerezi yok');
    }
    return cookie;
  };

  const cookiePair = (cookie: string) => cookie.split(';')[0];

  it('operasyon erişimini firma oturumlarından ayırır ve askıya almayı açık oturuma uygular', async () => {
    const registration = await register();
    const { organization, accessToken } = registration.body;
    const path = `/ops/organizations/${organization.id}/status`;
    const memberToken = `Bearer ${accessToken}`;
    const operatorToken = `Bearer ${opsKey}`;

    await request(server()).get('/ops/organizations').expect(401);
    await request(server())
      .get('/ops/organizations')
      .set('Authorization', memberToken)
      .expect(401);
    await request(server())
      .patch(path)
      .set('Authorization', memberToken)
      .send({ status: 'disabled' })
      .expect(401);
    await request(server())
      .get('/auth/me')
      .set('Authorization', operatorToken)
      .expect(401);

    const list = await request(server())
      .get('/ops/organizations')
      .query({ search: organization.name })
      .set('Authorization', operatorToken)
      .expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({ id: organization.id, status: 'active' }),
    ]);
    expect(list.body.items[0]).not.toHaveProperty('billing');

    await request(server())
      .patch(path)
      .set('Authorization', operatorToken)
      .send({ status: 'deleted' })
      .expect(400);
    await request(server())
      .patch(path)
      .set('Authorization', operatorToken)
      .send({ status: 'disabled' })
      .expect(200);
    await request(server())
      .get('/auth/me')
      .set('Authorization', memberToken)
      .expect(401);
    await request(server())
      .patch(path)
      .set('Authorization', operatorToken)
      .send({ status: 'active' })
      .expect(200);
    await request(server())
      .get('/auth/me')
      .set('Authorization', memberToken)
      .expect(200);
  });

  it('tarayicida refresh token govdede degil httpOnly cerezde', async () => {
    const response = await register();
    const cookie = refreshCookieOf(response);

    expect(response.body.accessToken).toBeDefined();
    expect(response.body.refreshToken).toBeUndefined();
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
  });

  it('cerezle yenileme yeni cerez ve access token verir', async () => {
    const login = await register();
    const cookie = cookiePair(refreshCookieOf(login));

    const refreshed = await request(server())
      .post('/auth/refresh')
      .set('Cookie', cookie)
      .expect(200);

    expect(refreshed.body.accessToken).toBeDefined();
    expect(cookiePair(refreshCookieOf(refreshed))).not.toBe(cookie);

    await request(server())
      .get('/auth/me')
      .set('Authorization', `Bearer ${refreshed.body.accessToken}`)
      .expect(200);
  });

  it('cerezsiz yenileme 401', async () => {
    await request(server()).post('/auth/refresh').expect(401);
  });

  it('cikis cerezi siler, oturumu ve access tokeni gecersiz kilar', async () => {
    const login = await register();
    const cookie = cookiePair(refreshCookieOf(login));
    const access = login.body.accessToken as string;

    const logout = await request(server())
      .post('/auth/logout')
      .set('Cookie', cookie)
      .expect(204);

    expect(refreshCookieOf(logout)).toMatch(/Expires=Thu, 01 Jan 1970/);
    await request(server())
      .post('/auth/refresh')
      .set('Cookie', cookie)
      .expect(401);
    await request(server())
      .get('/auth/me')
      .set('Authorization', `Bearer ${access}`)
      .expect(401);
  });

  it('oturum listesi mevcut cihazi isaretler, digerlerinden cikis calisir', async () => {
    const first = await register();
    const email = `ali${counter}@ornek.com`;
    const second = await request(server())
      .post('/auth/login')
      .set('User-Agent', 'Telefon')
      .send({ email, password: 'Sifre1234' })
      .expect(200);
    const auth = `Bearer ${second.body.accessToken}`;

    const list = await request(server())
      .get('/auth/sessions')
      .set('Authorization', auth)
      .expect(200);

    expect(list.body).toHaveLength(2);
    expect(
      list.body.filter((s: { current: boolean }) => s.current),
    ).toHaveLength(1);

    await request(server())
      .post('/auth/sessions/revoke-others')
      .set('Authorization', auth)
      .expect(204);

    await request(server())
      .get('/auth/me')
      .set('Authorization', `Bearer ${first.body.accessToken}`)
      .expect(401);
    const after = await request(server())
      .get('/auth/sessions')
      .set('Authorization', auth)
      .expect(200);
    expect(after.body).toHaveLength(1);
  });

  it('baskasinin oturumu silinemez', async () => {
    const victim = await register();
    const victimSessions = await request(server())
      .get('/auth/sessions')
      .set('Authorization', `Bearer ${victim.body.accessToken}`)
      .expect(200);
    const attacker = await register();

    await request(server())
      .delete(`/auth/sessions/${victimSessions.body[0].id}`)
      .set('Authorization', `Bearer ${attacker.body.accessToken}`)
      .expect(404);
    await request(server())
      .get('/auth/me')
      .set('Authorization', `Bearer ${victim.body.accessToken}`)
      .expect(200);
  });

  it('mobil istemci tokeni govdede alir ve govdeyle yeniler', async () => {
    const mobile = { 'X-Auth-Transport': 'body' };
    const login = await register(mobile);

    expect(login.body.refreshToken).toBeDefined();
    expect(login.headers['set-cookie']).toBeUndefined();

    const refreshed = await request(server())
      .post('/auth/refresh')
      .set(mobile)
      .send({ refreshToken: login.body.refreshToken })
      .expect(200);

    expect(refreshed.body.refreshToken).toBeDefined();
    expect(refreshed.body.refreshToken).not.toBe(login.body.refreshToken);
  });
});
