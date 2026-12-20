import { HttpStatus, Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { DomainException } from '../common/domain.exception';
import type { PlaythroughEntity } from '../playthrough/entities/playthrough.entity';
import {
  compareSemver,
  type StoryManifest,
} from '../story/content/manifest';
import { SaveSnapshotEntity } from './entities/save-snapshot.entity';
import { SaveRepository } from './save.repository';

export const SNAPSHOT_SCHEMA_VERSION_SUPPORTED = 1;

export interface SnapshotJsonV1 {
  status: PlaythroughEntity['status'];
  locationId: string;
  layoutVersion: number;
  currentNodeId: string | null;
  endingNodeId: string | null;
  consumedNodeIds: string[];
  fragmentIds: string[];
}

export interface CreateCheckpointInput {
  playthrough: PlaythroughEntity;
  consumedNodeIds: readonly string[];
  fragmentIds: readonly string[];
  manifest: StoryManifest;
  layoutVersion: number;
}

export interface SnapshotConsistencyInput {
  playthrough: PlaythroughEntity;
  consumedNodeIds: readonly string[];
  fragmentIds: readonly string[];
}

function sortedUnique(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function sameStringSet(left: unknown, right: readonly string[]): boolean {
  if (!Array.isArray(left) || !left.every((item) => typeof item === 'string')) {
    return false;
  }
  const normalizedLeft = [...new Set(left)].sort();
  const normalizedRight = sortedUnique(right);
  return (
    normalizedLeft.length === normalizedRight.length &&
    normalizedLeft.every((value, index) => value === normalizedRight[index])
  );
}

@Injectable()
export class SaveService {
  constructor(private readonly repository: SaveRepository) {}

  buildSnapshotJson(input: CreateCheckpointInput): SnapshotJsonV1 {
    const playthrough = input.playthrough;
    return {
      status: playthrough.status,
      locationId: playthrough.currentLocationId,
      layoutVersion: input.layoutVersion,
      currentNodeId: playthrough.currentNodeId,
      endingNodeId: playthrough.endingNodeId,
      consumedNodeIds: sortedUnique(input.consumedNodeIds),
      fragmentIds: sortedUnique(input.fragmentIds),
    };
  }

  async createCheckpoint(
    manager: EntityManager,
    input: CreateCheckpointInput,
  ): Promise<SaveSnapshotEntity> {
    if (input.manifest.schemaVersion !== SNAPSHOT_SCHEMA_VERSION_SUPPORTED) {
      throw new DomainException(
        HttpStatus.CONFLICT,
        'SAVE_SCHEMA_UNSUPPORTED',
        `不支持写入快照 schemaVersion：${input.manifest.schemaVersion}`,
      );
    }
    const snapshotJson = this.buildSnapshotJson(input);
    return this.repository.insert(manager, {
      playthroughId: input.playthrough.id,
      version: input.playthrough.version,
      schemaVersion: input.manifest.schemaVersion,
      contentVersion: input.manifest.contentVersion,
      status: input.playthrough.status,
      locationId: input.playthrough.currentLocationId,
      layoutVersion: input.layoutVersion,
      currentNodeId: input.playthrough.currentNodeId,
      endingNodeId: input.playthrough.endingNodeId,
      snapshotJson: snapshotJson as unknown as Record<string, unknown>,
    });
  }

  async getVisitedLocationIds(
    playthroughId: string,
    manager?: EntityManager,
  ): Promise<string[]> {
    return this.repository.findDistinctLocationIds(playthroughId, manager);
  }

  getLatest(
    playthroughId: string,
    manager?: EntityManager,
  ): Promise<SaveSnapshotEntity | null> {
    return this.repository.findLatestByPlaythroughId(playthroughId, manager);
  }

  assertSnapshotCompatible(
    snapshot: SaveSnapshotEntity,
    manifest: StoryManifest,
  ): void {
    if (snapshot.schemaVersion !== manifest.schemaVersion) {
      throw new DomainException(
        HttpStatus.CONFLICT,
        'SAVE_SCHEMA_UNSUPPORTED',
        `存档快照 schemaVersion ${snapshot.schemaVersion} 不受支持`,
      );
    }
    const versionInRange =
      compareSemver(snapshot.contentVersion, manifest.compatibleFromVersion) >= 0 &&
      compareSemver(snapshot.contentVersion, manifest.contentVersion) <= 0;
    if (!versionInRange) {
      throw new DomainException(
        HttpStatus.CONFLICT,
        'SAVE_CONTENT_INCOMPATIBLE',
        `存档内容版本 ${snapshot.contentVersion} 不在兼容范围内`,
      );
    }
  }

  assertSnapshotMatchesState(
    snapshot: SaveSnapshotEntity,
    input: SnapshotConsistencyInput,
  ): void {
    const playthrough = input.playthrough;
    const json = snapshot.snapshotJson;
    const consistent =
      snapshot.version === playthrough.version &&
      snapshot.status === playthrough.status &&
      snapshot.locationId === playthrough.currentLocationId &&
      snapshot.currentNodeId === playthrough.currentNodeId &&
      snapshot.endingNodeId === playthrough.endingNodeId &&
      json.status === snapshot.status &&
      json.locationId === snapshot.locationId &&
      json.layoutVersion === snapshot.layoutVersion &&
      json.currentNodeId === snapshot.currentNodeId &&
      json.endingNodeId === snapshot.endingNodeId &&
      sameStringSet(json.consumedNodeIds, input.consumedNodeIds) &&
      sameStringSet(json.fragmentIds, input.fragmentIds);

    if (!consistent) {
      throw new DomainException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'DATA_INTEGRITY_ERROR',
        '存档 checkpoint 与进度事实源不一致',
      );
    }
  }
}
