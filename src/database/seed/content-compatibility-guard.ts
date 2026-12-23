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
import { FragmentEntity } from '../../story/entities/fragment.entity';
import { StoryChoiceEntity } from '../../story/entities/story-choice.entity';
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
 * 历史行（不在当前内容包中）占用唯一键时会挡住当前内容包的写入
 * （location.sort_order、fragment.sort_order、story_choice(node_id, sort_order) 唯一），
 * 必须在 seed 前显式拒绝，而不是让 INSERT 以数据库唯一键错误失败。
 */
export function findHistoryUniqueKeyConflicts(
  existingLocations: readonly LocationEntity[],
  existingFragments: readonly FragmentEntity[],
  existingChoices: readonly StoryChoiceEntity[],
  content: StoryContent,
): string[] {
  const issues: string[] = [];

  const currentLocationIds = new Set(content.locations.map((item) => item.id));
  const locationSortOrders = new Set(content.locations.map((item) => item.sortOrder));
  for (const row of existingLocations) {
    if (!currentLocationIds.has(row.id) && locationSortOrders.has(row.sortOrder)) {
      issues.push(
        `历史地点 ${row.id}（sortOrder=${row.sortOrder}）占用排序，与当前内容包冲突；请调整当前内容包 sortOrder 或清理该历史行`,
      );
    }
  }

  const currentFragmentIds = new Set(content.fragments.map((item) => item.id));
  const fragmentSortOrders = new Set(content.fragments.map((item) => item.sortOrder));
  for (const row of existingFragments) {
    if (!currentFragmentIds.has(row.id) && fragmentSortOrders.has(row.sortOrder)) {
      issues.push(
        `历史碎片 ${row.id}（sortOrder=${row.sortOrder}）占用排序，与当前内容包冲突；请调整当前内容包 sortOrder 或清理该历史行`,
      );
    }
  }

  const currentChoiceIds = new Set(content.storyChoices.map((item) => item.id));
  const choiceKeys = new Set(
    content.storyChoices.map((item) => `${item.nodeId}#${item.sortOrder}`),
  );
  for (const row of existingChoices) {
    const key = `${row.nodeId}#${row.sortOrder}`;
    if (!currentChoiceIds.has(row.id) && choiceKeys.has(key)) {
      issues.push(
        `历史选项 ${row.id}（nodeId=${row.nodeId}, sortOrder=${row.sortOrder}）占用选项排序，与当前内容包冲突；请调整当前内容包 sortOrder 或清理该历史行`,
      );
    }
  }

  return issues;
}

/**
 * 同一布局（相同 id 与 layoutVersion）的内容或元数据发生变化时必须提升 layoutVersion，
 * 否则旧存档/日志记录的 layoutVersion 会被错误地当作新布局继续使用，
 * 前端也无法凭 layoutVersion 判断布局已变化。
 */
/**
 * 比较前归一化 layoutJson：schema 对缺省 portals 注入 []，但库里可能仍保留
 * 无 portals 字段的同版本旧行；缺省 portals 与 [] 语义等价，不应判为漂移。
 */
function normalizeLayoutJsonForComparison(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return value;
  }
  const record = value as Record<string, unknown>;
  if (record.portals === undefined) {
    return { ...record, portals: [] };
  }
  return record;
}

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
      canonicalJson(normalizeLayoutJsonForComparison(existing.layoutJson)) !==
      canonicalJson(normalizeLayoutJsonForComparison(layout.layout));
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
  const existingFragments = await manager.getRepository(FragmentEntity).find();
  const existingChoices = await manager
    .getRepository(StoryChoiceEntity)
    .find();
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
  issues.push(
    ...findHistoryUniqueKeyConflicts(
      existingLocations,
      existingFragments,
      existingChoices,
      content,
    ),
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
