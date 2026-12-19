import {
  createParamDecorator,
  HttpStatus,
  type ExecutionContext,
} from '@nestjs/common';
import { DomainException } from '../common/domain.exception';
import type { SessionUser } from './auth.service';
import type { AuthenticatedRequest } from './types';

export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): SessionUser => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.user) {
      throw new DomainException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        '未登录或会话已失效',
      );
    }
    return request.user;
  },
);
