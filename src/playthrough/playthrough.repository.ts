import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { PlaythroughChoiceLogEntity } from './entities/playthrough-choice-log.entity';
import { PlaythroughFragmentEntity } from './entities/playthrough-fragment.entity';
import { PlaythroughEntity } from './entities/playthrough.entity';

export interface PlaythroughInsertInput {
  userId: string;
  status: PlaythroughEntity['status'];
  currentLocationId: string;
  currentNodeId: string | null;
  endingNodeId: string | null;
  version: number;
}

export interface ChoiceLogWriteInput {
  userId: string;
  playthroughId: string;
  idempotencyKey: string;
  requestHash: string;
  nodeId: string;
  choiceId: string;
  nextNodeId: string | null;
  resultVersion: number;
  responseSchemaVersion: number;
  resultJson: Record<string, unknown>;
}

@Injectable()
export class PlaythroughRepository {
  constructor(
    @InjectRepository(PlaythroughEntity)
    private readonly playthroughs: Repository<PlaythroughEntity>,
    @InjectRepository(PlaythroughFragmentEntity)
    private readonly fragments: Repository<PlaythroughFragmentEntity>,
    @InjectRepository(PlaythroughChoiceLogEntity)
    private readonly choiceLogs: Repository<PlaythroughChoiceLogEntity>,
  ) {}

  private playthroughRepo(manager?: EntityManager): Repository<PlaythroughEntity> {
    return manager ? manager.getRepository(PlaythroughEntity) : this.playthroughs;
  }

  private fragmentRepo(
    manager?: EntityManager,
  ): Repository<PlaythroughFragmentEntity> {
    return manager
      ? manager.getRepository(PlaythroughFragmentEntity)
      : this.fragments;
  }

  private choiceLogRepo(
    manager?: EntityManager,
  ): Repository<PlaythroughChoiceLogEntity> {
    return manager
      ? manager.getRepository(PlaythroughChoiceLogEntity)
      : this.choiceLogs;
  }

  findActiveByUserId(
    userId: string,
    manager?: EntityManager,
  ): Promise<PlaythroughEntity | null> {
    return this.playthroughRepo(manager).findOneBy({
      userId,
      status: 'active',
    });
  }

  findLatestByUserId(
    userId: string,
    manager?: EntityManager,
  ): Promise<PlaythroughEntity | null> {
    return this.playthroughRepo(manager).findOne({
      where: { userId },
      order: { updatedAt: 'DESC', id: 'DESC' },
    });
  }

  findCurrentByUserId(
    userId: string,
    manager?: EntityManager,
  ): Promise<PlaythroughEntity | null> {
    return this.findActiveByUserId(userId, manager).then((active) =>
      active ?? this.findLatestByUserId(userId, manager),
    );
  }

  findActiveByUserIdForUpdate(
    userId: string,
    manager: EntityManager,
  ): Promise<PlaythroughEntity | null> {
    return this.playthroughRepo(manager)
      .createQueryBuilder('playthrough')
      .where('playthrough.userId = :userId', { userId })
      .andWhere('playthrough.status = :status', { status: 'active' })
      .setLock('pessimistic_write')
      .getOne();
  }

  findCurrentByUserIdForUpdate(
    userId: string,
    manager: EntityManager,
  ): Promise<PlaythroughEntity | null> {
    return this.findActiveByUserIdForUpdate(userId, manager).then((active) =>
      active ?? this.findLatestByUserIdForUpdate(userId, manager),
    );
  }

  private findLatestByUserIdForUpdate(
    userId: string,
    manager: EntityManager,
  ): Promise<PlaythroughEntity | null> {
    return this.playthroughRepo(manager)
      .createQueryBuilder('playthrough')
      .where('playthrough.userId = :userId', { userId })
      .orderBy('playthrough.updatedAt', 'DESC')
      .addOrderBy('playthrough.id', 'DESC')
      .setLock('pessimistic_write')
      .getOne();
  }

  findById(
    id: string,
    manager?: EntityManager,
  ): Promise<PlaythroughEntity | null> {
    return this.playthroughRepo(manager).findOneBy({ id });
  }

  findByIdForUpdate(
    id: string,
    manager: EntityManager,
  ): Promise<PlaythroughEntity | null> {
    return this.playthroughRepo(manager)
      .createQueryBuilder('playthrough')
      .where('playthrough.id = :id', { id })
      .setLock('pessimistic_write')
      .getOne();
  }

  insert(
    manager: EntityManager,
    input: PlaythroughInsertInput,
  ): Promise<PlaythroughEntity> {
    const repo = this.playthroughRepo(manager);
    return repo.save(repo.create(input));
  }

  save(
    entity: PlaythroughEntity,
    manager: EntityManager,
  ): Promise<PlaythroughEntity> {
    return this.playthroughRepo(manager).save(entity);
  }

  async findConsumedNodeIds(
    playthroughId: string,
    manager?: EntityManager,
  ): Promise<string[]> {
    const rows = await this.choiceLogRepo(manager)
      .createQueryBuilder('log')
      .select('log.nodeId', 'nodeId')
      .where('log.playthroughId = :playthroughId', { playthroughId })
      .getRawMany<{ nodeId: string }>();
    return [...new Set(rows.map((row) => row.nodeId))].sort();
  }

  async existsChoiceLogForNode(
    playthroughId: string,
    nodeId: string,
    manager?: EntityManager,
  ): Promise<boolean> {
    const row = await this.choiceLogRepo(manager).findOneBy({
      playthroughId,
      nodeId,
    });
    return row !== null;
  }

  findChoiceLogByUserAndKey(
    userId: string,
    idempotencyKey: string,
    manager?: EntityManager,
  ): Promise<PlaythroughChoiceLogEntity | null> {
    return this.choiceLogRepo(manager).findOneBy({ userId, idempotencyKey });
  }

  insertChoiceLog(
    manager: EntityManager,
    input: ChoiceLogWriteInput,
  ): Promise<PlaythroughChoiceLogEntity> {
    const repo = this.choiceLogRepo(manager);
    return repo.save(repo.create(input));
  }

  async findFragmentIds(
    playthroughId: string,
    manager?: EntityManager,
  ): Promise<string[]> {
    const rows = await this.fragmentRepo(manager)
      .createQueryBuilder('fragment')
      .select('fragment.fragmentId', 'fragmentId')
      .where('fragment.playthroughId = :playthroughId', { playthroughId })
      .getRawMany<{ fragmentId: string }>();
    return [...new Set(rows.map((row) => row.fragmentId))].sort();
  }

  async addFragmentIfAbsent(
    manager: EntityManager,
    playthroughId: string,
    fragmentId: string,
    sourceNodeId: string | null,
  ): Promise<boolean> {
    const repo = this.fragmentRepo(manager);
    const existing = await repo.findOneBy({ playthroughId, fragmentId });
    if (existing) {
      return false;
    }
    await repo.save(
      repo.create({
        playthroughId,
        fragmentId,
        sourceNodeId,
      }),
    );
    return true;
  }
}
