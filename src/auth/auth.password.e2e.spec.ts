import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import {
  acceptEmailInvitation,
  createAuthTestApp,
  registerOwner,
} from '../test-utils/auth-app';

/**
 * Sifre degisikligi e-posta altyapisi gerektirmez:
 * - herkes kendi sifresini degistirir, diger cihazlari kapanir
 * - sahip, sifresini unutan ekip uyesine yeni sifre verir
 */
describe('Sifre yonetimi (HTTP)', () => {
  jest.setTimeout(120_000);

  let app: INestApplication;
  let mails: Awaited<ReturnType<typeof createAuthTestApp>>['mails'];
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ app, close, mails } = await createAuthTestApp());
  });

  afterAll(async () => {
    await close?.();
  });

  const server = () => app.getHttpServer();
  const bearer = (token: string) => `Bearer ${token}`;

  const login = (email: string, password: string) =>
    request(server()).post('/auth/login').send({ email, password });

  describe('kayit onayi', () => {
    const body = {
      organizationName: 'Onaysiz Atolye',
      name: 'Ali',
      email: `onay-${Date.now()}@ornek.com`,
      phone: '5551112233',
      password: 'Sifre1234',
    };

    it('kosullar onaylanmadan kayit olunmaz', async () => {
      await request(server()).post('/auth/register').send(body).expect(400);
      await request(server())
        .post('/auth/register')
        .send({ ...body, acceptTerms: false })
        .expect(400);
    });

    it('onayla kayit olunur', async () => {
      await request(server())
        .post('/auth/register')
        .send({ ...body, acceptTerms: true })
        .expect(201);
    });
  });

  describe('kendi sifresini degistirme', () => {
    it('dogru mevcut sifreyle degisir; eski sifre calismaz', async () => {
      const { response, email, password } = await registerOwner(app);

      await request(server())
        .post('/auth/change-password')
        .set('Authorization', bearer(response.body.accessToken))
        .send({ currentPassword: password, newPassword: 'YeniSifre99' })
        .expect(204);

      await login(email, password).expect(401);
      await login(email, 'YeniSifre99').expect(200);
    });

    it('diger cihazlari kapatir, mevcut cihazi korur', async () => {
      const { response, email, password } = await registerOwner(app);
      const other = await login(email, password).expect(200);

      await request(server())
        .post('/auth/change-password')
        .set('Authorization', bearer(response.body.accessToken))
        .send({ currentPassword: password, newPassword: 'YeniSifre99' })
        .expect(204);

      await request(server())
        .get('/auth/me')
        .set('Authorization', bearer(other.body.accessToken))
        .expect(401);
      await request(server())
        .get('/auth/me')
        .set('Authorization', bearer(response.body.accessToken))
        .expect(200);
    });

    it('yanlis mevcut sifre 400 (401 degil: panel oturumu yenilemeye calismasin)', async () => {
      const { response } = await registerOwner(app);

      await request(server())
        .post('/auth/change-password')
        .set('Authorization', bearer(response.body.accessToken))
        .send({ currentPassword: 'Yanlis1234', newPassword: 'YeniSifre99' })
        .expect(400);
    });

    it('zayif veya ayni sifreyi reddeder', async () => {
      const { response, password } = await registerOwner(app);
      const auth = bearer(response.body.accessToken);

      await request(server())
        .post('/auth/change-password')
        .set('Authorization', auth)
        .send({ currentPassword: password, newPassword: 'kisa' })
        .expect(400);
      await request(server())
        .post('/auth/change-password')
        .set('Authorization', auth)
        .send({ currentPassword: password, newPassword: password })
        .expect(400);
    });
  });

  describe('sahibin uyeye sifre vermesi', () => {
    const setupTeam = async () => {
      const owner = await registerOwner(app);
      const ownerAuth = bearer(owner.response.body.accessToken);

      await request(server())
        .patch('/organizations/me/process-steps')
        .set('Authorization', ownerAuth)
        .send({ steps: ['imalat'] })
        .expect(200);

      const memberEmail = `usta-${Date.now()}@ornek.com`;
      const member = await request(server())
        .post('/users')
        .set('Authorization', ownerAuth)
        .send({
          name: 'Veli Usta',
          email: memberEmail,
          phone: '5551112244',
          role: 'usta',
        })
        .expect(201);

      await acceptEmailInvitation(
        app,
        ownerAuth,
        member.body.id,
        mails,
        'Usta12345',
      );
      const memberSession = await login(memberEmail, 'Usta12345').expect(200);

      return {
        owner,
        ownerAuth,
        memberId: member.body.id as string,
        memberEmail,
        memberAuth: bearer(memberSession.body.accessToken),
      };
    };

    it('uyeye yeni sifre verir ve acik oturumlarini kapatir', async () => {
      const team = await setupTeam();

      await request(server())
        .patch(`/users/${team.memberId}/password`)
        .set('Authorization', team.ownerAuth)
        .send({ password: 'YeniUsta77' })
        .expect(204);

      await request(server())
        .get('/auth/me')
        .set('Authorization', team.memberAuth)
        .expect(401);
      await login(team.memberEmail, 'Usta12345').expect(401);
      await login(team.memberEmail, 'YeniUsta77').expect(200);
    });

    it('uye baskasinin sifresini degistiremez', async () => {
      const team = await setupTeam();

      await request(server())
        .patch(`/users/${team.memberId}/password`)
        .set('Authorization', team.memberAuth)
        .send({ password: 'YeniUsta77' })
        .expect(403);
    });

    it('baska firmanin uyesine dokunulamaz', async () => {
      const team = await setupTeam();
      const stranger = await registerOwner(app);

      await request(server())
        .patch(`/users/${team.memberId}/password`)
        .set('Authorization', bearer(stranger.response.body.accessToken))
        .send({ password: 'YeniUsta77' })
        .expect(404);
    });

    it('sahip kendi sifresini bu uctan degistiremez', async () => {
      const team = await setupTeam();
      const me = await request(server())
        .get('/auth/me')
        .set('Authorization', team.ownerAuth)
        .expect(200);

      await request(server())
        .patch(`/users/${me.body.user.id}/password`)
        .set('Authorization', team.ownerAuth)
        .send({ password: 'YeniSifre99' })
        .expect(400);
    });
  });
});
