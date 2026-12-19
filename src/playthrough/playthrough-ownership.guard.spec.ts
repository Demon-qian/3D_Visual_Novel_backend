import type { ExecutionContext } from '@nestjs/common';
import type { AuthenticatedRequest } from '../auth/types';
import { DomainException } from '../common/domain.exception';
import { PlaythroughOwnershipGuard } from './playthrough-ownership.guard';
import type { PlaythroughRepository } from './playthrough.repository';
import type { PlaythroughEntity } from './entities/playthrough.entity';

function contextFor(request: Partial<AuthenticatedRequest>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

function playthroughOf(userId: string): PlaythroughEntity {
  return { id: '1', userId } as PlaythroughEntity;
}

describe('PlaythroughOwnershipGuard', () => {
  function createGuard() {
    const repository = {
      findById: jest.fn(),
      findActiveByUserId: jest.fn(),
    };
    const guard = new PlaythroughOwnershipGuard(
      repository as unknown as PlaythroughRepository,
    );
    return { guard, repository };
  }

  const request = {
    user: { id: 'u1', username: 'demo_player', displayName: null },
  } as Partial<AuthenticatedRequest>;

  it('allows the owner of the active playthrough', async () => {
    const { guard, repository } = createGuard();
    repository.findActiveByUserId.mockResolvedValue(playthroughOf('u1'));

    await expect(guard.canActivate(contextFor(request))).resolves.toBe(true);
    expect(repository.findActiveByUserId).toHaveBeenCalledWith('u1');
  });

  it('rejects with 404 when the user has no active playthrough', async () => {
    const { guard, repository } = createGuard();
    repository.findActiveByUserId.mockResolvedValue(null);

    await expect(
      guard.canActivate(contextFor(request)),
    ).rejects.toMatchObject({ code: 'PLAYTHROUGH_NOT_FOUND' });
  });

  it('rejects another user playthrough with 403 PLAYTHROUGH_FORBIDDEN', async () => {
    const { guard, repository } = createGuard();
    repository.findActiveByUserId.mockResolvedValue(playthroughOf('other'));

    try {
      await guard.canActivate(contextFor(request));
      throw new Error('expected guard to reject');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainException);
      expect((error as DomainException).code).toBe('PLAYTHROUGH_FORBIDDEN');
      expect((error as DomainException).getStatus()).toBe(403);
    }
  });

  it('checks :playthroughId ownership when present', async () => {
    const { guard, repository } = createGuard();
    repository.findById.mockResolvedValue(playthroughOf('other'));
    const requestWithParam = {
      ...request,
      params: { playthroughId: '99' },
    } as Partial<AuthenticatedRequest>;

    await expect(
      guard.canActivate(contextFor(requestWithParam)),
    ).rejects.toMatchObject({ code: 'PLAYTHROUGH_FORBIDDEN' });
    expect(repository.findById).toHaveBeenCalledWith('99');
  });
});
