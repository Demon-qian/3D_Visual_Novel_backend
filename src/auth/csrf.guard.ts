import { HttpStatus, Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { DomainException } from '../common/domain.exception';
import { APP_ENV } from '../config/app-config.module';
import type { Env } from '../config/env';
import { constantTimeEqual } from './crypto';
import { parseCookies } from './cookie-utils';
import type { AuthenticatedRequest } from './types';

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(@Inject(APP_ENV) private readonly env: Env) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const cookies = parseCookies(request.headers.cookie);
    const cookieToken = cookies[this.env.CSRF_COOKIE_NAME];
    const headerValue = request.headers['x-csrf-token'];
    const headerToken = Array.isArray(headerValue) ? headerValue[0] : headerValue;
    if (
      !cookieToken ||
      !headerToken ||
      !constantTimeEqual(cookieToken, headerToken)
    ) {
      throw new DomainException(
        HttpStatus.FORBIDDEN,
        'CSRF_INVALID',
        'CSRF 校验失败',
      );
    }
    return true;
  }
}
