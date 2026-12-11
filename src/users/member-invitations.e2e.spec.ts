import * as request from 'supertest';
import { ObjectId } from 'mongodb';
import { DatabaseService } from '../database/database.service';
import { MailService } from '../mail/mail.service';
import {
  createAuthTestApp,
  linkToken,
  registerOwner,
} from '../test-utils/auth-app';

describe('Üye davetleri (HTTP)', () => {
  jest.setTimeout(120_000);
  let testApp: Awaited<ReturnType<typeof createAuthTestApp>>;
  const http = () => request(testApp.app.getHttpServer());
  const password = 'Usta12345';

  beforeAll(async () => {
    testApp = await createAuthTestApp();
  });

  afterAll(async () => {
    await testApp?.close();
  });

  async function ownerAuth() {
    const { response } = await registerOwner(testApp.app);
    return `Bearer ${response.body.accessToken}`;
  }

  const createMember = (auth: string) =>
    http()
      .post('/users')
      .set('Authorization', auth)
      .send({ name: 'Yeni Usta', role: 'usta' });

  const send = (
    auth: string,
    id: string,
    channel: 'email' | 'sms',
    destination?: string,
  ) =>
    http()
      .post(`/users/${id}/invitations`)
      .set('Authorization', auth)
      .send({ channel, destination });

  const accept = (token: string) =>
    http()
      .post('/auth/accept-invitation')
      .send({ token, newPassword: password });

  const users = () =>
    testApp.app.get(DatabaseService).getCatalogDb().collection('users');

  it('iletişim bilgisi olmadan birden fazla üye oluşturur ve daveti firma bazında yetkilendirir', async () => {
    const auth = await ownerAuth();
    const other = await ownerAuth();
    const { body: member } = await createMember(auth).expect(201);
    await createMember(auth).expect(201);
    expect(member).toMatchObject({
      invitationPending: true,
      email: '',
      phone: '',
    });
    await send(other, member.id, 'email', 'usta@example.com').expect(404);
    await send(auth, member.id, 'email').expect(400);
    await http()
      .patch(`/users/${member.id}/password`)
      .set('Authorization', auth)
      .send({ password })
      .expect(400);
    await http()
      .post('/users')
      .set('Authorization', auth)
      .send({ name: 'Yeni Usta', role: 'usta', password })
      .expect(400);
  });

  it('e-posta davetini yeniler ve eşzamanlı kabulde sadece bir şifre oluşturur', async () => {
    const auth = await ownerAuth();
    const { body: member } = await createMember(auth).expect(201);
    const email = 'davet@example.com';
    await send(auth, member.id, 'email', email).expect(204);
    const previous = linkToken(testApp.mails.at(-1)!.text);
    await http().post('/auth/login').send({ email, password }).expect(401);
    await send(auth, member.id, 'email').expect(204);
    const current = linkToken(testApp.mails.at(-1)!.text);
    await accept(previous).expect(400);
    const attempts = await Promise.all([accept(current), accept(current)]);
    expect(attempts.map(({ status }) => status).sort()).toEqual([204, 400]);
    await http().post('/auth/login').send({ email, password }).expect(200);
  });

  it('süresi dolan, iptal edilen ve sağlayıcı hatası alan davetleri reddeder', async () => {
    const auth = await ownerAuth();
    const { body: member } = await createMember(auth).expect(201);
    const id = new ObjectId(member.id);
    await send(auth, member.id, 'email', 'davet-iptal@example.com').expect(204);
    const expired = linkToken(testApp.mails.at(-1)!.text);
    await users().updateOne(
      { _id: id },
      { $set: { 'invitation.expiresAt': new Date(0) } },
    );
    await accept(expired).expect(400);

    let failedMessage = '';
    const mail = jest
      .spyOn(testApp.app.get(MailService), 'send')
      .mockImplementationOnce(async (message) => {
        failedMessage = message.text;
        throw new Error('Sağlayıcı erişilemiyor');
      });
    try {
      await send(auth, member.id, 'email').expect(503);
    } finally {
      mail.mockRestore();
    }
    await accept(linkToken(failedMessage)).expect(400);
    await send(auth, member.id, 'email').expect(204);
    const revoked = linkToken(testApp.mails.at(-1)!.text);
    await http()
      .patch(`/users/${member.id}`)
      .set('Authorization', auth)
      .send({ status: 'disabled' })
      .expect(200);
    await accept(revoked).expect(400);
  });

  it('SMS davetinden sonra doğrulanmış telefonla giriş ve şifre sıfırlama sağlar', async () => {
    const auth = await ownerAuth();
    const { body: member } = await createMember(auth).expect(201);
    const { body: other } = await createMember(auth).expect(201);
    const phone = '05551112233';
    await send(auth, member.id, 'sms', phone).expect(204);
    expect(testApp.sms.at(-1)?.phone).toBe('+905551112233');
    await accept(linkToken(testApp.sms.at(-1)!.text)).expect(204);
    await send(auth, other.id, 'sms', phone).expect(409);
    await http().post('/auth/login').send({ phone, password }).expect(200);
    const count = testApp.sms.length;
    await http().post('/auth/forgot-password').send({ phone }).expect(204);
    for (
      let attempt = 0;
      attempt < 100 && testApp.sms.length === count;
      attempt++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(testApp.sms).toHaveLength(count + 1);
    const newPassword = 'YeniSifre87';
    await http()
      .post('/auth/reset-password')
      .send({
        token: linkToken(testApp.sms.at(-1)!.text),
        newPassword,
      })
      .expect(204);
    await http().post('/auth/login').send({ phone, password }).expect(401);
    await http()
      .post('/auth/login')
      .send({ phone, password: newPassword })
      .expect(200);
  });
});
