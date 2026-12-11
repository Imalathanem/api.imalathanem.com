import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { startTestMongo, uniqueDbName } from './test-mongo';
import * as request from 'supertest';
import { configureApp } from '../app.setup';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { DevicesModule } from '../devices/devices.module';
import { IdempotencyInterceptor } from '../idempotency/idempotency.interceptor';
import { SmsService } from '../sms/sms.service';
import { MailMessage, MailService } from '../mail/mail.service';

/**
 * Kimlik uclarini gercek MongoDB ve gercek modullerle ayaga kaldirir.
 * HTTP testleri ayni kurulumu paylassin diye ayri durur.
 */
export async function createAuthTestApp(): Promise<{
  app: INestApplication;
  /** Gonderilen e-postalar; gercek Resend yerine buraya dusurulur. */
  mails: MailMessage[];
  sms: { phone: string; text: string }[];
  close: () => Promise<void>;
}> {
  const mails: MailMessage[] = [];
  const sms: { phone: string; text: string }[] = [];
  const mongo = await startTestMongo();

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
            NODE_ENV: 'test',
            PANEL_URL: 'https://panel.test',
          }),
        ],
      }),
      DatabaseModule,
      AuthModule,
      DevicesModule,
    ],
    providers: [{ provide: APP_INTERCEPTOR, useClass: IdempotencyInterceptor }],
  })
    .overrideProvider(MailService)
    .useValue({
      send: async (message: MailMessage) => {
        mails.push(message);
      },
    })
    .overrideProvider(SmsService)
    .useValue({
      send: async (phone: string, text: string) => {
        sms.push({ phone, text });
      },
    })
    .compile();

  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();

  return {
    app,
    mails,
    sms,
    close: async () => {
      await app.close();
      await mongo.stop();
    },
  };
}

let counter = 0;

/** Yeni firma + sahip; e-posta her cagrida benzersiz. */
export async function registerOwner(
  app: INestApplication,
  headers: Record<string, string> = {},
): Promise<{ response: request.Response; email: string; password: string }> {
  counter += 1;
  const email = `sahip${counter}-${Date.now()}@ornek.com`;
  const password = 'Sifre1234';

  const response = await request(app.getHttpServer())
    .post('/auth/register')
    .set(headers)
    .send({
      organizationName: `Atolye ${counter}`,
      name: 'Ali Usta',
      email,
      phone: '5551112233',
      password,
      acceptTerms: true,
    })
    .expect(201);

  return { response, email, password };
}

export function linkToken(message: string): string {
  const token = message.match(/[?&]token=([A-Za-z0-9_-]+)/)?.[1];
  if (!token) throw new Error('Mesajda bağlantı bulunamadı');
  return token;
}

export async function acceptEmailInvitation(
  app: INestApplication,
  authorization: string,
  userId: string,
  mails: MailMessage[],
  newPassword: string,
): Promise<void> {
  const http = request(app.getHttpServer());
  await http
    .post(`/users/${userId}/invitations`)
    .set('Authorization', authorization)
    .send({ channel: 'email' })
    .expect(204);
  await http
    .post('/auth/accept-invitation')
    .send({ token: linkToken(mails.at(-1)?.text ?? ''), newPassword })
    .expect(204);
}
