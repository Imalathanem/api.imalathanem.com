import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { DatabaseService } from '../database/database.service';
import { MailMessage } from '../mail/mail.service';
import { createAuthTestApp, registerOwner } from '../test-utils/auth-app';

/**
 * E-postayla sifre sifirlama: tek kullanimlik, 30 dakikalik baglanti.
 * Yanit her zaman ayni; e-postanin kayitli olup olmadigi anlasilmaz.
 */
describe('Sifre sifirlama (HTTP)', () => {
  jest.setTimeout(120_000);

  let app: INestApplication;
  let mails: MailMessage[];
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ app, mails, close } = await createAuthTestApp());
  });

  afterAll(async () => {
    await close?.();
  });

  beforeEach(() => {
    mails.length = 0;
  });

  const server = () => app.getHttpServer();

  const forgot = (email: string) =>
    request(server()).post('/auth/forgot-password').send({ email });

  const reset = (token: string, newPassword: string) =>
    request(server()).post('/auth/reset-password').send({ token, newPassword });

  const login = (email: string, password: string) =>
    request(server()).post('/auth/login').send({ email, password });

  /** E-postadaki baglantidan tokeni cikarir. */
  const tokenFrom = (mail: MailMessage | undefined): string => {
    const match = mail?.text.match(/sifre-sifirla\?token=([\w-]+)/);
    if (!match) {
      throw new Error('e-postada baglanti yok');
    }
    return match[1];
  };

  // Talep e-postasi arka planda gider; testte gelmesini bekle.
  const waitForMail = async () => {
    for (let i = 0; i < 250 && mails.length === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    return mails[mails.length - 1];
  };

  it('kayitli e-postaya panel baglantisi gonderir', async () => {
    const { email } = await registerOwner(app);

    await forgot(email).expect(204);
    const mail = await waitForMail();

    expect(mail?.to).toBe(email);
    expect(mail?.text).toContain('https://panel.test/sifre-sifirla?token=');
  });

  it('kayitsiz e-postada da ayni yaniti verir, e-posta gondermez', async () => {
    await forgot('kimse-yok@ornek.com').expect(204);
    await new Promise((resolve) => setTimeout(resolve, 200));

    expect(mails).toHaveLength(0);
  });

  it('baglantiyla sifre degisir, oturumlar kapanir, token tek kullanimlik', async () => {
    const { response, email, password } = await registerOwner(app);
    await forgot(email).expect(204);
    const token = tokenFrom(await waitForMail());

    await reset(token, 'YeniSifre77').expect(204);

    await login(email, password).expect(401);
    await login(email, 'YeniSifre77').expect(200);
    await request(server())
      .get('/auth/me')
      .set('Authorization', `Bearer ${response.body.accessToken}`)
      .expect(401);
    await reset(token, 'BaskaSifre88').expect(400);
  });

  it('yeni talep onceki baglantiyi gecersiz kilar', async () => {
    const { email } = await registerOwner(app);
    await forgot(email).expect(204);
    const first = tokenFrom(await waitForMail());
    mails.length = 0;
    await forgot(email).expect(204);
    const second = tokenFrom(await waitForMail());

    await reset(first, 'YeniSifre77').expect(400);
    await reset(second, 'YeniSifre77').expect(204);
  });

  it('suresi dolan baglanti calismaz', async () => {
    const { email } = await registerOwner(app);
    await forgot(email).expect(204);
    const token = tokenFrom(await waitForMail());

    await app
      .get(DatabaseService)
      .getCatalogDb()
      .collection('password_resets')
      .updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });

    await reset(token, 'YeniSifre77').expect(400);
  });

  it('bir hesaba saatte en fazla 3 e-posta gider', async () => {
    const { email } = await registerOwner(app);

    // Es zamanli: sayim ile ekleme arasindaki yarisi da yakalar.
    await Promise.all(
      Array.from({ length: 6 }, () => forgot(email).expect(204)),
    );
    await new Promise((resolve) => setTimeout(resolve, 1000));

    expect(mails.filter((mail) => mail.to === email)).toHaveLength(3);
  });

  it('zayif yeni sifre ve uydurma token reddedilir', async () => {
    const { email } = await registerOwner(app);
    await forgot(email).expect(204);
    const token = tokenFrom(await waitForMail());

    await reset(token, 'kisa').expect(400);
    await reset('uydurma-token', 'YeniSifre77').expect(400);
  });

  it('sifre sifirlama giris kilidini de kaldirir', async () => {
    const { email } = await registerOwner(app);
    for (let i = 0; i < 5; i += 1) {
      await login(email, 'Yanlis1234');
    }
    await login(email, 'Yanlis1234').expect(429);

    await forgot(email).expect(204);
    const token = tokenFrom(await waitForMail());
    await reset(token, 'YeniSifre77').expect(204);

    await login(email, 'YeniSifre77').expect(200);
  });
});
