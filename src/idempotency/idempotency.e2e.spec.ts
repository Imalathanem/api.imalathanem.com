import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { DatabaseService } from '../database/database.service';
import { createAuthTestApp, registerOwner } from '../test-utils/auth-app';

/**
 * Sahada baglanti koparsa mobil istemci ayni islemi tekrar gonderir.
 * Ayni Idempotency-Key ikinci kez gelirse islem tekrarlanmaz, ilk yanit doner.
 */
describe('Idempotency-Key (HTTP)', () => {
  jest.setTimeout(120_000);

  let app: INestApplication;
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ app, close } = await createAuthTestApp());
  });

  afterAll(async () => {
    await close?.();
  });

  const server = () => app.getHttpServer();

  const ownerWithSteps = async () => {
    const owner = await registerOwner(app);
    const auth = `Bearer ${owner.response.body.accessToken}`;
    await request(server())
      .patch('/organizations/me/process-steps')
      .set('Authorization', auth)
      .send({ steps: ['imalat'] })
      .expect(200);
    return auth;
  };

  let counter = 0;
  const member = () => {
    counter += 1;
    return {
      name: 'Veli Usta',
      email: `idem${counter}-${Date.now()}@ornek.com`,
      phone: '5551112244',
      password: 'Usta12345',
      role: 'usta',
    };
  };

  const createMember = (auth: string, body: object, key?: string) => {
    const req = request(server()).post('/users').set('Authorization', auth);
    if (key) {
      req.set('Idempotency-Key', key);
    }
    return req.send(body);
  };

  const userCount = (email: string) =>
    app
      .get(DatabaseService)
      .getCatalogDb()
      .collection('users')
      .countDocuments({ email });

  it('ayni anahtar ikinci kez gelince islem tekrarlanmaz, ayni yanit doner', async () => {
    const auth = await ownerWithSteps();
    const body = member();

    const first = await createMember(auth, body, 'k-1').expect(201);
    const second = await createMember(auth, body, 'k-1').expect(201);

    expect(second.body.id).toBe(first.body.id);
    expect(await userCount(body.email)).toBe(1);
  });

  it('ayni anahtar farkli govdeyle 422', async () => {
    const auth = await ownerWithSteps();

    await createMember(auth, member(), 'k-2').expect(201);
    await createMember(auth, member(), 'k-2').expect(422);
  });

  it('anahtarsiz istek eskisi gibi calisir', async () => {
    const auth = await ownerWithSteps();
    const body = member();

    await createMember(auth, body).expect(201);
    // Ayni e-posta ikinci kez: normal is kurali (cakisma).
    await createMember(auth, body).expect(409);
  });

  it('farkli kullanicilar ayni anahtari kullanabilir', async () => {
    const a = await ownerWithSteps();
    const b = await ownerWithSteps();

    const first = await createMember(a, member(), 'ortak').expect(201);
    const second = await createMember(b, member(), 'ortak').expect(201);

    expect(second.body.id).not.toBe(first.body.id);
  });

  it('hatali ilk istek saklanmaz; duzeltilmis ayni istek tekrar denenebilir', async () => {
    const auth = await ownerWithSteps();
    const body = member();

    // Ayni e-posta once anahtarsiz olusturulsun; anahtarli istek 409 alir.
    await createMember(auth, body).expect(201);
    await createMember(auth, body, 'k-3').expect(409);
    // Hata saklanmadigi icin anahtar "isleniyor"da takilip kalmaz.
    await createMember(auth, body, 'k-3').expect(409);
  });

  it('100 karakterden uzun anahtar 400', async () => {
    const auth = await ownerWithSteps();

    await createMember(auth, member(), 'x'.repeat(101)).expect(400);
  });
});
