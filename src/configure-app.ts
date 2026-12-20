import { ValidationPipe, type INestApplication } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { AllExceptionsFilter } from './common/http-exception.filter';
import {
  createOriginCheckMiddleware,
  normalizeOriginList,
} from './common/origin-check.middleware';
import { requestIdMiddleware } from './common/request-id.middleware';
import { requestLogMiddleware } from './common/request-log.middleware';
import { securityHeadersMiddleware } from './common/security-headers.middleware';
import { APP_ENV } from './config/app-config.module';
import type { Env } from './config/env';

export function configureApp(app: INestApplication): Env {
  const env = app.get<Env>(APP_ENV);
  app.setGlobalPrefix('api');
  const expressApp = app.getHttpAdapter().getInstance() as {
    set: (key: string, value: unknown) => void;
  };
  expressApp.set('trust proxy', env.TRUST_PROXY);
  app.use(requestIdMiddleware);
  app.use(requestLogMiddleware);
  app.use(securityHeadersMiddleware(env));
  app.use(createOriginCheckMiddleware(normalizeOriginList(env.CORS_ORIGIN)));
  // 登录是未认证写接口：强制要求 Origin/Referer 命中白名单，防止 login CSRF
  app.use(
    '/api/auth/login',
    createOriginCheckMiddleware(normalizeOriginList(env.CORS_ORIGIN), {
      requireOrigin: true,
    }),
  );
  app.use('/api/auth', (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.enableCors({
    origin: normalizeOriginList(env.CORS_ORIGIN),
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
