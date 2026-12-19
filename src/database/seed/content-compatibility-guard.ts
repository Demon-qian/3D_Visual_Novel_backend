import type { EntityManager } from 'typeorm';
import {
  compareSemver,
  parseSemver,
  type StoryManifest,
} from '../../story/content/manifest';
import type {
  SceneLayoutContent,
  StoryContent,
} from '../../story/content/story-schema';
import { LocationEntity } from '../../location/entities/location.entity';
import { SceneLayoutEntity } from '../../location/entities/scene-layout.entity';
import { StoryNodeEntity } from '../../story/entities/story-node.entity';
import { SaveSnapshotEntity } from '../../save/entities/save-snapshot.entity';
import { PlaythroughChoiceLogEntity } from '../../playthrough/entities/playthrough-choice-log.entity';

export class SeedContentCompatibilityError extends Error {
  constructor(readonly issues: string[]) {
    super(
      `现有存档/日志引用的内容与当前内容包不兼容（${issues.length} 项）：\n${issues
        .map((issue) => `- ${issue}`)
        .join('\n')}`,
    );
    this.name = 'SeedContentCompatibilityError';
  }
}

export interface StoredLayoutRow {
  id: string;
  locationId: string;
  layoutVersion: number;
  schemaVersion: number;
  compatibleFromVersion: number;
  layoutJson: unknown;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    const items = value.map((item) => canonicalJson(item));
    return `[${items.join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const entries = keys.map(
    (key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`,
  );
  return `{${entries.join(',')}}`;
}

/**
 * 同一布局（相同 id 与 layoutVersion）的内容或元数据发生变化时必须提升 layoutVersion，
 * 否则旧存档/日志记录的 layoutVersion 会被错误地当作新布局继续使用，
 * 前端也无法凭 layoutVersion 判断布局已变化。
 */
export function findLayoutVersionConflicts(
  existingLayouts: readonly StoredLayoutRow[],
  incomingLayouts: readonly SceneLayoutContent[],
): string[] {
  const issues: string[] = [];
  const existingById = new Map(
    existingLayouts.map((row) => [row.id, row] as const),
  );
  for (const layout of incomingLayouts) {
    const existing = existingById.get(layout.id);
    if (!existing || existing.layoutVersion !== layout.layoutVersion) {
      continue;
    }
    const metadataChanged =
      existing.locationId !== layout.locationId ||
      existing.schemaVersion !== layout.schemaVersion ||
      existing.compatibleFromVersion !== layout.compatibleFromVersion;
    const contentChanged =
      canonicalJson(existing.layoutJson) !== canonicalJson(layout.layout);
    if (metadataChanged || contentChanged) {
      issues.push(
        `布局 ${layout.id}（${layout.locationId}#${layout.layoutVersion}）内容发生变化但 layoutVersion 未提升；请提升 layoutVersion 并使用新的布局 ID`,
      );
    }
  }
  return issues;
}

/**
 * seed 前兼容守卫：旧 save_snapshot / playthrough_choice_log 引用的地点、布局、节点
 * 必须由当前内容包覆盖，或由库中 content_version 落在 manifest 兼容范围内的历史行覆盖。
 * 必须在调用方事务内执行，失败时抛错让 seed 整体回滚。
 */
export async function assertSeedCompatibleWithStoredReferences(
  manager: EntityManager,
  content: StoryContent,
  manifest: StoryManifest,
): Promise<void> {
  const issues: string[] = [];
  const compatibleRange = `[${manifest.compatibleFromVersion}, ${manifest.contentVersion}]`;

  const isVersionCompatible = (version: string | null | undefined): boolean => {
    if (!version || parseSemver(version) === null) {
      return false;
    }
    return (
      compareSemver(version, manifest.compatibleFromVersion) >= 0 &&
      compareSemver(version, manifest.contentVersion) <= 0
    );
  };

  const currentLocationIds = new Set(content.locations.map((item) => item.id));
  const currentLayoutKeys = new Set(
    content.sceneLayouts.map((item) => `${item.locationId}:${item.layoutVersion}`),
  );
  const currentNodeIds = new Set(content.storyNodes.map((item) => item.id));

  const existingLocations = await manager.getRepository(LocationEntity).find();
  const existingLayouts = await manager.getRepository(SceneLayoutEntity).find();
  const existingNodes = await manager.getRepository(StoryNodeEntity).find();
  const existingLocationVersions = new Map(
    existingLocations.map((row) => [row.id, row.contentVersion] as const),
  );
  const existingLayoutVersions = new Map<string, string>(
    existingLayouts.map(
      (row) =>
        [`${row.locationId}:${row.layoutVersion}`, row.contentVersion] as const,
    ),
  );
  const existingNodeVersions = new Map(
    existingNodes.map((row) => [row.id, row.contentVersion] as const),
  );

  issues.push(
    ...findLayoutVersionConflicts(existingLayouts, content.sceneLayouts),
  );

  const snapshots = await manager.getRepository(SaveSnapshotEntity).find();
  const choiceLogs = await manager
    .getRepository(PlaythroughChoiceLogEntity)
    .createQueryBuilder('log')
    .select(['log.id', 'log.nodeId', 'log.nextNodeId'])
    .getMany();

  const checkLocation = (owner: string, locationId: string): void => {
    if (currentLocationIds.has(locationId)) {
      return;
    }
    const existingVersion = existingLocationVersions.get(locationId);
    if (existingVersion === undefined) {
      issues.push(`${owner} 引用的地点不存在：${locationId}`);
      return;
    }
    if (!isVersionCompatible(existingVersion)) {
      issues.push(
        `${owner} 引用的地点 ${locationId} 的 content_version=${existingVersion} 超出 manifest 兼容范围 ${compatibleRange}`,
      );
    }
  };

  const checkLayout = (
    owner: string,
    locationId: string,
    layoutVersion: number,
  ): void => {
    const key = `${locationId}:${layoutVersion}`;
    if (currentLayoutKeys.has(key)) {
      return;
    }
    const existingVersion = existingLayoutVersions.get(key);
    if (existingVersion === undefined) {
      issues.push(
        `${owner} 引用的布局不存在：${locationId}#${layoutVersion}`,
      );
      return;
    }
    if (!isVersionCompatible(existingVersion)) {
      issues.push(
        `${owner} 引用的布局 ${locationId}#${layoutVersion} 的 content_version=${existingVersion} 超出 manifest 兼容范围 ${compatibleRange}`,
      );
    }
  };

  const checkNode = (owner: string, nodeId: string): void => {
    if (currentNodeIds.has(nodeId)) {
      return;
    }
    const existingVersion = existingNodeVersions.get(nodeId);
    if (existingVersion === undefined) {
      issues.push(`${owner} 引用的节点不存在：${nodeId}`);
      return;
    }
    if (!isVersionCompatible(existingVersion)) {
      issues.push(
        `${owner} 引用的节点 ${nodeId} 的 content_version=${existingVersion} 超出 manifest 兼容范围 ${compatibleRange}`,
      );
    }
  };

  for (const snapshot of snapshots) {
    const owner = `save_snapshot(${snapshot.id})`;
    if (!isVersionCompatible(snapshot.contentVersion)) {
      issues.push(
        `${owner} content_version=${snapshot.contentVersion} 超出 manifest 兼容范围 ${compatibleRange}`,
      );
    }
    checkLocation(owner, snapshot.locationId);
    checkLayout(owner, snapshot.locationId, snapshot.layoutVersion);
    if (snapshot.currentNodeId !== null) {
      checkNode(owner, snapshot.currentNodeId);
    }
    if (snapshot.endingNodeId !== null) {
      checkNode(owner, snapshot.endingNodeId);
    }
  }

  for (const log of choiceLogs) {
    const owner = `playthrough_choice_log(${log.id})`;
    checkNode(`${owner}.node_id`, log.nodeId);
    if (log.nextNodeId !== null) {
      checkNode(`${owner}.next_node_id`, log.nextNodeId);
    }
  }

  if (issues.length > 0) {
    throw new SeedContentCompatibilityError(issues);
  }
}
