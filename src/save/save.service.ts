import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { DomainException } from '../common/domain.exception';
import { SchemaMigrationRegistry } from '../common/schema-migration';
import type { PlaythroughEntity } from '../playthrough/entities/playthrough.entity';
import {
  compareSemver,
  type StoryManifest,
} from '../story/content/manifest';
import { SaveSnapshotEntity } from './entities/save-snapshot.entity';
import { SaveRepository } from './save.repository';

export const SNAPSHOT_SCHEMA_VERSION_SUPPORTED = 1;

/**
 * 快照结构迁移注册表：仅在注册了 from -> 当前版本的显式迁移函数时，才允许读取
 * 旧 schema_version 的 snapshot_json；当前没有旧结构需要迁移，默认空表即拒绝。
 */
export const SNAPSHOT_SCHEMA_MIGRATIONS = new SchemaMigrationRegistry<
  Record<string, unknown>,
  Record<string, unknown>
>(SNAPSHOT_SCHEMA_VERSION_SUPPORTED);

export interface SnapshotJsonV1 {
  status: PlaythroughEntity['status'];
  locationId: string;
  layoutVersion: number;
  currentNodeId: string | null;
  endingNodeId: string | null;
  consumedNodeIds: string[];
  fragmentIds: string[];
}

/** 当前快照结构（schemaVersion=1）的运行时校验，用于迁移结果验收。 */
export function isSnapshotJsonV1(value: unknown): value is SnapshotJsonV1 {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  const status = record.status;
  const isStringOrNull = (item: unknown): boolean =>
    item === null || typeof item === 'string';
  return (
    (status === 'active' || status === 'ended') &&
    typeof record.locationId === 'string' &&
    typeof record.layoutVersion === 'number' &&
    Number.isInteger(record.layoutVersion) &&
    isStringOrNull(record.currentNodeId) &&
    isStringOrNull(record.endingNodeId) &&
    Array.isArray(record.consumedNodeIds) &&
    record.consumedNodeIds.every((item) => typeof item === 'string') &&
    Array.isArray(record.fragmentIds) &&
    record.fragmentIds.every((item) => typeof item === 'string')
  );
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
  constructor(
    private readonly repository: SaveRepository,
    @Optional()
    private readonly migrations: SchemaMigrationRegistry<
      Record<string, unknown>,
      Record<string, unknown>
    > = SNAPSHOT_SCHEMA_MIGRATIONS,
  ) {}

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

  /**
   * 兼容校验：旧 schema_version 只有在注册了显式迁移时才允许继续读取（内存迁移后
   * 按当前结构校验）；未注册迁移一律 409 SAVE_SCHEMA_UNSUPPORTED，不静默迁移/重置。
   * 返回当前结构下的 snapshot_json 供后续一致性校验使用。
   */
  assertSnapshotCompatible(
    snapshot: SaveSnapshotEntity,
    manifest: StoryManifest,
  ): Record<string, unknown> {
    if (this.migrations.needsMigration(snapshot.schemaVersion)) {
      if (!this.migrations.hasMigration(snapshot.schemaVersion)) {
        throw new DomainException(
          HttpStatus.CONFLICT,
          'SAVE_SCHEMA_UNSUPPORTED',
          `存档快照 schemaVersion ${snapshot.schemaVersion} 不受支持`,
        );
      }
      if (manifest.schemaVersion !== this.migrations.currentVersion) {
        throw new DomainException(
          HttpStatus.CONFLICT,
          'SAVE_SCHEMA_UNSUPPORTED',
          `不支持的 manifest schemaVersion：${manifest.schemaVersion}`,
        );
      }
      let migrated: Record<string, unknown> | null | undefined;
      try {
        migrated = this.migrations.migrate(
          snapshot.schemaVersion,
          snapshot.snapshotJson,
        );
      } catch {
        throw new DomainException(
          HttpStatus.CONFLICT,
          'SAVE_SCHEMA_UNSUPPORTED',
          `存档快照 schemaVersion ${snapshot.schemaVersion} 迁移失败`,
        );
      }
      // 迁移返回 null/undefined 或结构不合法一律视为失败，不能把旧数据标成新 schema
      if (
        migrated === null ||
        migrated === undefined ||
        typeof migrated !== 'object' ||
        Array.isArray(migrated) ||
        !isSnapshotJsonV1(migrated)
      ) {
        throw new DomainException(
          HttpStatus.CONFLICT,
          'SAVE_SCHEMA_UNSUPPORTED',
          `存档快照 schemaVersion ${snapshot.schemaVersion} 迁移结果不合法`,
        );
      }
      snapshot.snapshotJson = migrated;
      snapshot.schemaVersion = manifest.schemaVersion;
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
    return snapshot.snapshotJson;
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
