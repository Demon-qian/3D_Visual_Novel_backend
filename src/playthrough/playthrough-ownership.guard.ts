import {
  HttpStatus,
  Injectable,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { DomainException } from '../common/domain.exception';
import type { AuthenticatedRequest } from '../auth/types';
import { PlaythroughRepository } from './playthrough.repository';

@Injectable()
export class PlaythroughOwnershipGuard implements CanActivate {
  constructor(private readonly repository: PlaythroughRepository) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const user = request.user;
    if (!user) {
      throw new DomainException(
        HttpStatus.UNAUTHORIZED,
        'UNAUTHENTICATED',
        '未登录或会话已失效',
      );
    }
    const params = (
      request as unknown as { params?: Record<string, string | undefined> }
    ).params;
    const paramPlaythroughId = params?.playthroughId;
    const playthrough = paramPlaythroughId
      ? await this.repository.findById(paramPlaythroughId)
      : await this.repository.findCurrentByUserId(user.id);
    if (!playthrough) {
      throw new DomainException(
        HttpStatus.NOT_FOUND,
        'PLAYTHROUGH_NOT_FOUND',
        paramPlaythroughId ? '存档不存在' : '没有进行中的游戏',
      );
    }
    if (playthrough.userId !== user.id) {
      throw new DomainException(
        HttpStatus.FORBIDDEN,
        'PLAYTHROUGH_FORBIDDEN',
        '无权访问该存档',
      );
    }
    return true;
  }
}
