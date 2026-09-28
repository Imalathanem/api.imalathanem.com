import { INestApplication } from '@nestjs/common';
import { ObjectId } from 'mongodb';
import * as request from 'supertest';
import { SessionsService } from '../sessions/sessions.service';
import { createAuthTestApp, registerOwner } from '../test-utils/auth-app';

/**
 * Bildirim token'i cihaz oturumuna baglidir: oturum kapaninca (cikis,
 * iptal, sifre degisikligi) o telefona bildirim gitmesi de durur.
 */
describe('Push token (HTTP)', () => {
  jest.setTimeout(120_000);

  let app: INestApplication;
  let close: () => Promise<void>;
  let counter = 0;

  beforeAll(async () => {
    ({ app, close } = await createAuthTestApp());
  });

  afterAll(async () => {
    await close?.();
  });

  const server = () => app.getHttpServer();
  const sessions = () => app.get(SessionsService);

  const token = () => {
    counter += 1;
    return `ExponentPushToken[test-${counter}-${Date.now()}]`;
  };

  const setToken = (auth: string, value: string, platform = 'android') =>
    request(server())
      .put('/devices/push-token')
      .set('Authorization', auth)
      .send({ token: value, platform });

  const login = async () => {
    const { response, email, password } = await registerOwner(app, {
      'X-Auth-Transport': 'body',
    });
    return {
      userId: new ObjectId(response.body.user.id as string),
      auth: `Bearer ${response.body.accessToken}`,
      refreshToken: response.body.refreshToken as string,
      email,
      password,
    };
  };

  const tokensOf = async (userId: ObjectId) =>
    (await sessions().activePushTokens([userId])).map((row) => row.token);

  it('kaydedilen token aktif oturumun tokenlari arasinda doner', async () => {
    const user = await login();
    const value = token();

    await setToken(user.auth, value).expect(204);

    expect(await tokensOf(user.userId)).toEqual([value]);
  });

  it('ayni token baska oturuma kaydedilince eskisinden kalkar', async () => {
    const first = await login();
    const second = await login();
    const value = token();

    await setToken(first.auth, value).expect(204);
    await setToken(second.auth, value).expect(204);

    expect(await tokensOf(first.userId)).toEqual([]);
    expect(await tokensOf(second.userId)).toEqual([value]);
  });

  it('silinen token donmez', async () => {
    const user = await login();
    await setToken(user.auth, token()).expect(204);

    await request(server())
      .delete('/devices/push-token')
      .set('Authorization', user.auth)
      .expect(204);

    expect(await tokensOf(user.userId)).toEqual([]);
  });

  it('cikis yapilan oturumun tokeni gonderime girmez', async () => {
    const user = await login();
    await setToken(user.auth, token()).expect(204);

    await request(server())
      .post('/auth/logout')
      .set('X-Auth-Transport', 'body')
      .send({ refreshToken: user.refreshToken })
      .expect(204);

    expect(await tokensOf(user.userId)).toEqual([]);
  });

  it('gecersiz token bicimi ve platform 400', async () => {
    const user = await login();

    await setToken(user.auth, 'rastgele').expect(400);
    await setToken(user.auth, token(), 'windows').expect(400);
  });

  it('removePushTokens verilen tokenlari siler', async () => {
    const user = await login();
    const value = token();
    await setToken(user.auth, value).expect(204);

    await sessions().removePushTokens([value]);

    expect(await tokensOf(user.userId)).toEqual([]);
  });

  it('kimliksiz istek 401', async () => {
    await request(server())
      .put('/devices/push-token')
      .send({ token: token(), platform: 'ios' })
      .expect(401);
  });
});
