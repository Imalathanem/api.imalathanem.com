import { INestApplication } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import * as request from 'supertest';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { configureApp } from './app.setup';

/**
 * Uygulama kurulumu: guvenlik basliklari her ortamda, Swagger yalnizca
 * gelistirmede. Production'da API haritasi disariya acilmamali.
 */
describe('configureApp', () => {
  jest.setTimeout(30_000);

  const createApp = async (
    env: Record<string, string>,
  ): Promise<INestApplication> => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          ignoreEnvFile: true,
          ignoreEnvVars: true,
          load: [() => env],
        }),
      ],
      controllers: [AppController],
      providers: [AppService],
    }).compile();

    const app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
    return app;
  };

  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
    app = undefined;
  });

  it('guvenlik basliklarini ekler', async () => {
    app = await createApp({ NODE_ENV: 'production' });

    const response = await request(app.getHttpServer()).get('/');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['strict-transport-security']).toBeDefined();
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('production ortaminda Swagger kapali', async () => {
    app = await createApp({ NODE_ENV: 'production' });

    await request(app.getHttpServer()).get('/docs').expect(404);
  });

  it('gelistirme ortaminda Swagger acik', async () => {
    app = await createApp({ NODE_ENV: 'development' });

    await request(app.getHttpServer()).get('/docs').expect(200);
  });
});
