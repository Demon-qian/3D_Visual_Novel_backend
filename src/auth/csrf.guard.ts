import { HttpStatus, Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { SESSION_COOKIE_NAME } from '../config/env';
import { DomainException } from '../common/domain.exception';
import { APP_ENV } from '../config/app-config.module';
import type { Env } from '../config/env';
import { constantTimeEqual } from './crypto';
import { parseCookies } from './cookie-utils';
import { SessionTokenService } from './session-token.service';
import type { AuthenticatedRequest } from './types';

/**
 * 双提交 CSRF + 会话绑定：
 * 1) Cookie 中的 CSRF token 与 `X-CSRF-Token` 请求头必须存在且恒定时间相等；
 * 2) 两者还必须等于签名会话 token 内嵌的 csrf 串（登录时签发），
 *    防止攻击者自造 CSRF Cookie/Header 对诱导用户发起写请求；
 * 3) 旧版无内嵌 csrf 的会话视为无效，需要重新登录。
 */
@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(
    @Inject(APP_ENV) private readonly env: Env,
    private readonly tokenService: SessionTokenService,
  ) {}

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
      this.reject();
    }
    const sessionToken = cookies[SESSION_COOKIE_NAME];
    const payload = sessionToken ? this.tokenService.verify(sessionToken) : null;
    if (
      !payload ||
      !payload.csrf ||
      !constantTimeEqual(payload.csrf, cookieToken)
    ) {
      this.reject();
    }
    return true;
  }

  private reject(): never {
    throw new DomainException(
      HttpStatus.FORBIDDEN,
      'CSRF_INVALID',
      'CSRF 校验失败',
    );
  }
}
