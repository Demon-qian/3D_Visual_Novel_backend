import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { SaveSnapshotEntity } from './entities/save-snapshot.entity';

export interface SnapshotWriteInput {
  playthroughId: string;
  version: number;
  schemaVersion: number;
  contentVersion: string;
  status: SaveSnapshotEntity['status'];
  locationId: string;
  layoutVersion: number;
  currentNodeId: string | null;
  endingNodeId: string | null;
  snapshotJson: Record<string, unknown>;
}

@Injectable()
export class SaveRepository {
  constructor(
    @InjectRepository(SaveSnapshotEntity)
    private readonly snapshots: Repository<SaveSnapshotEntity>,
  ) {}

  private repository(manager?: EntityManager): Repository<SaveSnapshotEntity> {
    return manager ? manager.getRepository(SaveSnapshotEntity) : this.snapshots;
  }

  findLatestByPlaythroughId(
    playthroughId: string,
    manager?: EntityManager,
  ): Promise<SaveSnapshotEntity | null> {
    return this.repository(manager).findOne({
      where: { playthroughId },
      order: { version: 'DESC' },
    });
  }

  insert(
    manager: EntityManager,
    input: SnapshotWriteInput,
  ): Promise<SaveSnapshotEntity> {
    const repo = this.repository(manager);
    return repo.save(repo.create(input));
  }
}
