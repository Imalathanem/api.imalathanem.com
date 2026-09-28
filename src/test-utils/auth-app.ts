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
import { MailMessage, MailService } from '../mail/mail.service';

/**
 * Kimlik uclarini gercek MongoDB ve gercek modullerle ayaga kaldirir.
 * HTTP testleri ayni kurulumu paylassin diye ayri durur.
 */
export async function createAuthTestApp(): Promise<{
  app: INestApplication;
  /** Gonderilen e-postalar; gercek SMTP yerine buraya dusurulur. */
  mails: MailMessage[];
  close: () => Promise<void>;
}> {
  const mails: MailMessage[] = [];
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
      isConfigured: () => true,
      send: async (message: MailMessage) => {
        mails.push(message);
      },
    })
    .compile();

  const app = moduleRef.createNestApplication();
  configureApp(app);
  await app.init();

  return {
    app,
    mails,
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
