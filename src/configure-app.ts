import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { AllExceptionsFilter } from './common/http-exception.filter';
import { requestIdMiddleware } from './common/request-id.middleware';
import { requestLogMiddleware } from './common/request-log.middleware';
import { APP_ENV } from './config/app-config.module';
import type { Env } from './config/env';

export function configureApp(app: INestApplication): Env {
  const env = app.get<Env>(APP_ENV);
  app.setGlobalPrefix('api');
  app.use(requestIdMiddleware);
  app.use(requestLogMiddleware);
  app.enableCors({
    origin: env.CORS_ORIGIN.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    credentials: true,
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  return env;
}
