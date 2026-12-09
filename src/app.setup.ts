import { INestApplication, RequestMethod, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { json } from 'express';
import helmet from 'helmet';
import { createRequestContextMiddleware } from './common/middleware/request-context.middleware';

export function configureApp(app: INestApplication): void {
  const configService = app.get(ConfigService);
  const nodeEnv = configService.get<string>('NODE_ENV', 'development');
  const trustProxy = configService.get<boolean>('TRUST_PROXY', false);
  const corsOriginsRaw = configService.get<string>('CORS_ORIGINS', '');
  const swaggerEnabled = configService.get<boolean>('SWAGGER_ENABLED', true);

  if (trustProxy) {
    (app as NestExpressApplication).set('trust proxy', 1);
  }

  app.use(
    helmet(
      swaggerEnabled
        ? {
            contentSecurityPolicy: {
              directives: {
                defaultSrc: ["'self'"],
                styleSrc: ["'self'", "'unsafe-inline'"],
                imgSrc: ["'self'", 'data:'],
                scriptSrc: ["'self'", "'unsafe-inline'"],
              },
            },
          }
        : undefined,
    ),
  );

  app.use(json({ limit: '32kb' }));
  app.use(createRequestContextMiddleware(nodeEnv !== 'test'));

  const allowedOrigins = corsOriginsRaw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  if (allowedOrigins.length > 0) {
    app.enableCors({
      origin: allowedOrigins,
      methods: ['GET', 'POST', 'PATCH', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Request-Id'],
    });
  }

  app.setGlobalPrefix('api/v1', {
    exclude: [
      { path: 'health', method: RequestMethod.GET },
      { path: 'health/live', method: RequestMethod.GET },
    ],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.enableShutdownHooks();
}
