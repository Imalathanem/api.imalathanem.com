import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser = require('cookie-parser');
import helmet from 'helmet';

/**
 * Uygulama geneli ayarlar. main.ts'den ayri durur ki testler ayni kurulumu
 * veritabanina baglanmadan dogrulayabilsin.
 */
export function configureApp(app: INestApplication): void {
  const configService = app.get(ConfigService);
  const isProduction = configService.get<string>('NODE_ENV') === 'production';

  // Ters vekil (nginx vb.) arkasinda gercek istemci IP'si: oturum listesi ve
  // istek sinirlayici icin. Ornek: TRUST_PROXY=1 (tek vekil).
  const trustProxy = configService.get<string>('TRUST_PROXY');
  if (trustProxy) {
    const hops = Number(trustProxy);
    app
      .getHttpAdapter()
      .getInstance()
      .set('trust proxy', Number.isNaN(hops) ? trustProxy : hops);
  }

  app.use(cookieParser());

  // Yalnizca JSON donen bir API: CSP en kisitli haliyle yeterli.
  // Swagger arayuzu satir ici betik kullandigi icin gelistirmede CSP kapali.
  app.use(
    helmet({
      contentSecurityPolicy: isProduction
        ? {
            directives: {
              defaultSrc: ["'none'"],
              frameAncestors: ["'none'"],
            },
          }
        : false,
      frameguard: { action: 'deny' },
      crossOriginResourcePolicy: { policy: 'same-site' },
    }),
  );

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const corsOrigins =
    configService.get<string>('CORS_ORIGINS') ??
    'http://localhost:5173,http://localhost:4321';

  app.enableCors({
    origin: corsOrigins.split(',').map((origin) => origin.trim()),
    credentials: true,
  });

  // API haritasi production'da disariya acilmaz.
  if (!isProduction) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('İmalathanem API')
      .setDescription('Katalog auth API')
      .setVersion('1.0')
      .addBearerAuth()
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }
}
