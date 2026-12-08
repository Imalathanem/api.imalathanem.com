import type { IncomingMessage, ServerResponse } from 'node:http';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function createApp() {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  return app;
}

async function bootstrap() {
  const app = await createApp();
  const configService = app.get(ConfigService);

  // SIGTERM'de (deploy, yeniden baslatma) acik baglantilar duzgun kapansin.
  app.enableShutdownHooks();

  await app.listen(configService.get<number>('PORT') ?? 3000);
}

async function initializeApp() {
  const app = await createApp();
  await app.init();
  return app;
}

let initializedApp: ReturnType<typeof initializeApp> | undefined;

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const app = await (initializedApp ??= initializeApp());
  app.getHttpAdapter().getInstance()(request, response);
}

if (require.main === module && process.env.VERCEL !== '1') {
  void bootstrap();
}
