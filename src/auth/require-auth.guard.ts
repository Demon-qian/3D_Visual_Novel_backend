import { HttpStatus, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { SESSION_COOKIE_NAME } from '../config/env';
import { DomainException } from '../common/domain.exception';
import { AuthService } from './auth.service';
import { parseCookies } from './cookie-utils';
import type { AuthenticatedRequest } from './types';

@Injectable()
export class RequireAuthGuard implements CanActivate {
  constructor(private readonly authService: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = parseCookies(request.headers.cookie)[SESSION_COOKIE_NAME];
    if (!token) {
      throw new DomainException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        '未登录或会话已失效',
      );
    }
    const user = await this.authService.getUserFromSessionToken(token);
    if (!user) {
      throw new DomainException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        '未登录或会话已失效',
      );
    }
    request.user = user;
    return true;
  }
}
