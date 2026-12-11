import * as request from 'supertest';
import {
  acceptEmailInvitation,
  createAuthTestApp,
  registerOwner,
} from '../test-utils/auth-app';

describe('Özel roller (HTTP)', () => {
  jest.setTimeout(120_000);

  let testApp: Awaited<ReturnType<typeof createAuthTestApp>>;

  beforeAll(async () => {
    testApp = await createAuthTestApp();
  });

  afterAll(async () => {
    await testApp?.close();
  });

  it('organizasyon sınırını korur ve açık oturumda rol değişikliğini uygular', async () => {
    const { app } = testApp;
    const http = request(app.getHttpServer());
    const owner = (await registerOwner(app)).response.body.accessToken;
    const otherOwner = (await registerOwner(app)).response.body.accessToken;
    const authorize = (token: string) => `Bearer ${token}`;

    for (const token of [owner, otherOwner]) {
      await http
        .patch('/organizations/me/process-steps')
        .set('Authorization', authorize(token))
        .send({ steps: ['olcu'] })
        .expect(200);
    }

    const roleInput = { name: 'Saha sorumlusu', permissions: ['work.note'] };
    const { body: role } = await http
      .post('/roles')
      .set('Authorization', authorize(owner))
      .send(roleInput)
      .expect(201);
    expect(role.permissions).toEqual(['work.read', 'work.note']);

    await http
      .post('/roles')
      .set('Authorization', authorize(owner))
      .send({ ...roleInput, name: ' SAHA SORUMLUSU ' })
      .expect(409);
    await http
      .patch(`/roles/${role.id}`)
      .set('Authorization', authorize(otherOwner))
      .send(roleInput)
      .expect(404);

    const member = {
      name: 'Ayşe Usta',
      phone: '5551112233',
      email: 'saha-role@ornek.com',
      roleId: role.id,
    };
    await http
      .post('/users')
      .set('Authorization', authorize(otherOwner))
      .send(member)
      .expect(404);
    const { body: created } = await http
      .post('/users')
      .set('Authorization', authorize(owner))
      .send(member)
      .expect(201);
    expect(created).toMatchObject({
      role: 'custom',
      roleName: role.name,
      roleId: role.id,
    });

    const password = 'Sifre1234';
    await acceptEmailInvitation(
      app,
      authorize(owner),
      created.id,
      testApp.mails,
      password,
    );
    const { body: login } = await http
      .post('/auth/login')
      .send({ email: member.email, password })
      .expect(200);
    const memberAuthorization = authorize(login.accessToken);
    await http
      .get('/roles')
      .set('Authorization', memberAuthorization)
      .expect(403);

    await http
      .patch(`/roles/${role.id}`)
      .set('Authorization', authorize(owner))
      .send({ name: role.name, permissions: ['stock.read'] })
      .expect(200);
    const { body: profile } = await http
      .get('/auth/me')
      .set('Authorization', memberAuthorization)
      .expect(200);
    expect(profile.user.permissions).toEqual(['stock.read']);

    await http
      .patch(`/users/${created.id}`)
      .set('Authorization', authorize(owner))
      .send({ role: 'olcu' })
      .expect(200);
    const { body: reassigned } = await http
      .get('/auth/me')
      .set('Authorization', memberAuthorization)
      .expect(200);
    expect(reassigned.user.role).toBe('olcu');
    expect(reassigned.user.roleId).toBeUndefined();
  });
});
