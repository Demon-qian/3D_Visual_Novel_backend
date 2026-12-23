import type { ZodError } from 'zod';
import { manifestSchema, type StoryManifest } from './manifest';
import {
  CURRENT_LAYOUT_SCHEMA_VERSION,
  LAYOUT_SCHEMA_MIGRATIONS,
  getLayoutContentSchema,
  storyContentSchema,
  type PrerequisiteContent,
  type SceneLayoutContent,
  type StoryChoiceContent,
  type StoryContent,
  type StoryNodeContent,
} from './story-schema';

export interface StoryValidationIssue {
  path: string;
  message: string;
}

export type StoryValidationResult =
  | { ok: true; manifest: StoryManifest; content: StoryContent }
  | { ok: false; issues: StoryValidationIssue[] };

function formatZodIssues(
  error: ZodError,
  pathPrefix?: string,
): StoryValidationIssue[] {
  return error.issues.map((issue) => {
    const relativePath = issue.path.map((segment) => String(segment)).join('.');
    const fullPath = [pathPrefix, relativePath].filter(Boolean).join('.');
    return {
      path: fullPath || '(root)',
      message: issue.message,
    };
  });
}

function prerequisiteSatisfied(
  prerequisite: PrerequisiteContent | null,
  fragmentCount: number,
): boolean {
  if (prerequisite === null) {
    return true;
  }
  if (prerequisite.op === 'gte') {
    return fragmentCount >= prerequisite.value;
  }
  if (prerequisite.op === 'lt') {
    return fragmentCount < prerequisite.value;
  }
  return fragmentCount === prerequisite.value;
}

export interface StoryGraphValidationOptions {
  maxReachabilityStates?: number;
  /** 已注册迁移函数的旧布局 schemaVersion 集合（用于兼容区间跨版本校验）。 */
  migratableLayoutSchemaVersions?: readonly number[];
}

export const DEFAULT_MAX_REACHABILITY_STATES = 10_000;

/** 与前端漫游层保持一致的玩家碰撞尺寸，用于布局可达性校验。 */
const LAYOUT_PLAYER_RADIUS = 0.35;
const LAYOUT_PLAYER_HEIGHT = 1.7;
const LAYOUT_GRID_STEP = 0.25;

type BoxBounds = SceneLayoutContent['layout']['triggerZones'][number]['bounds'];

function overlapsPlayerHeightAt(bounds: BoxBounds, feetY: number): boolean {
  return (
    bounds.minY < feetY + LAYOUT_PLAYER_HEIGHT && bounds.maxY > feetY
  );
}

function overlapsCircle(
  x: number,
  z: number,
  bounds: BoxBounds,
): boolean {
  const closestX = Math.min(Math.max(x, bounds.minX), bounds.maxX);
  const closestZ = Math.min(Math.max(z, bounds.minZ), bounds.maxZ);
  const dx = x - closestX;
  const dz = z - closestZ;
  return dx * dx + dz * dz < LAYOUT_PLAYER_RADIUS * LAYOUT_PLAYER_RADIUS;
}

function isBlockedAt(
  layout: SceneLayoutContent['layout'],
  x: number,
  z: number,
): boolean {
  const feetY = layout.spawn.y;
  const solids = [
    ...layout.geometry.buildings,
    ...layout.geometry.colliders,
  ];
  return solids.some(
    (box) =>
      overlapsPlayerHeightAt(box.bounds, feetY) &&
      overlapsCircle(x, z, box.bounds),
  );
}

function cellKey(gx: number, gz: number): string {
  return `${gx}:${gz}`;
}

/**
 * 从出生点出发按网格 BFS，判断玩家中心能否在 base 层到达目标区域内部。
 * 网格范围取出生点与目标区域（含 0.5m 容差）的并集，避免只围绕目标区域裁剪。
 */
function canReachBounds(
  layout: SceneLayoutContent['layout'],
  bounds: BoxBounds,
): boolean {
  const margin = 0.5;
  const spawn = layout.spawn;
  const startGx = Math.round(spawn.x / LAYOUT_GRID_STEP);
  const startGz = Math.round(spawn.z / LAYOUT_GRID_STEP);
  if (isBlockedAt(layout, spawn.x, spawn.z)) {
    return false;
  }
  const inZone = (x: number, z: number): boolean =>
    x >= bounds.minX &&
    x <= bounds.maxX &&
    z >= bounds.minZ &&
    z <= bounds.maxZ;
  if (inZone(spawn.x, spawn.z)) {
    return true;
  }
  const minGx = Math.min(
    startGx,
    Math.floor((bounds.minX - margin) / LAYOUT_GRID_STEP),
  );
  const maxGx = Math.max(
    startGx,
    Math.ceil((bounds.maxX + margin) / LAYOUT_GRID_STEP),
  );
  const minGz = Math.min(
    startGz,
    Math.floor((bounds.minZ - margin) / LAYOUT_GRID_STEP),
  );
  const maxGz = Math.max(
    startGz,
    Math.ceil((bounds.maxZ + margin) / LAYOUT_GRID_STEP),
  );
  const visited = new Set<string>([cellKey(startGx, startGz)]);
  const queue: Array<[number, number]> = [[startGx, startGz]];
  const directions: Array<[number, number]> = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) {
      break;
    }
    const [gx, gz] = current;
    for (const [dx, dz] of directions) {
      const nx = gx + dx;
      const nz = gz + dz;
      const key = cellKey(nx, nz);
      if (visited.has(key)) {
        continue;
      }
      if (nx < minGx || nx > maxGx || nz < minGz || nz > maxGz) {
        continue;
      }
      const x = nx * LAYOUT_GRID_STEP;
      const z = nz * LAYOUT_GRID_STEP;
      if (isBlockedAt(layout, x, z)) {
        continue;
      }
      if (inZone(x, z)) {
        return true;
      }
      visited.add(key);
      queue.push([nx, nz]);
    }
  }
  return false;
}

/**
 * 校验已经通过 zod 的剧情内容包的图结构、引用与可达成规则。
 * 纯函数，不依赖 Nest/TypeORM/文件系统。
 */
export function validateStoryGraph(
  content: StoryContent,
  options: StoryGraphValidationOptions = {},
): StoryValidationIssue[] {
  const maxReachabilityStates =
    options.maxReachabilityStates ?? DEFAULT_MAX_REACHABILITY_STATES;
  const issues: StoryValidationIssue[] = [];
  const addIssue = (path: string, message: string): void => {
    issues.push({ path, message });
  };

  if (content.locations.length === 0) {
    addIssue('locations', '至少需要 1 个地点');
  }

  const locationById = new Map<string, StoryContent['locations'][number]>();
  for (const location of content.locations) {
    if (locationById.has(location.id)) {
      addIssue(`locations.${location.id}`, `重复的地点 ID：${location.id}`);
    } else {
      locationById.set(location.id, location);
    }
  }

  const fragmentById = new Map<string, StoryContent['fragments'][number]>();
  for (const fragment of content.fragments) {
    if (fragmentById.has(fragment.id)) {
      addIssue(`fragments.${fragment.id}`, `重复的碎片 ID：${fragment.id}`);
    } else {
      fragmentById.set(fragment.id, fragment);
    }
  }

  const nodeById = new Map<string, StoryNodeContent>();
  for (const node of content.storyNodes) {
    if (nodeById.has(node.id)) {
      addIssue(`storyNodes.${node.id}`, `重复的节点 ID：${node.id}`);
    } else {
      nodeById.set(node.id, node);
    }
  }

  const choiceIdSet = new Set<string>();
  for (const choice of content.storyChoices) {
    if (choiceIdSet.has(choice.id)) {
      addIssue(`storyChoices.${choice.id}`, `重复的选项 ID：${choice.id}`);
    } else {
      choiceIdSet.add(choice.id);
    }
  }

  const layoutIdSet = new Set<string>();
  const layoutVersionKeys = new Set<string>();
  const triggerZoneIdOwners = new Map<string, string>();
  const triggerZones: Array<{ layout: SceneLayoutContent; zone: SceneLayoutContent['layout']['triggerZones'][number] }> = [];
  const portalIdOwners = new Map<string, string>();

  for (const layout of content.sceneLayouts) {
    if (layoutIdSet.has(layout.id)) {
      addIssue(`sceneLayouts.${layout.id}`, `重复的布局 ID：${layout.id}`);
    } else {
      layoutIdSet.add(layout.id);
    }

    if (!locationById.has(layout.locationId)) {
      addIssue(
        `sceneLayouts.${layout.id}.locationId`,
        `布局引用的地点不存在：${layout.locationId}`,
      );
    }

    const versionKey = `${layout.locationId}:${layout.layoutVersion}`;
    if (layoutVersionKeys.has(versionKey)) {
      addIssue(
        `sceneLayouts.${layout.id}.layoutVersion`,
        `同一地点 layoutVersion 重复：${layout.locationId} / ${layout.layoutVersion}`,
      );
    } else {
      layoutVersionKeys.add(versionKey);
    }

    if (getLayoutContentSchema(layout.schemaVersion) === undefined) {
      addIssue(
        `sceneLayouts.${layout.id}.schemaVersion`,
        `不支持的布局 schemaVersion：${layout.schemaVersion}`,
      );
    }

    for (const zone of layout.layout.triggerZones) {
      const existingOwner = triggerZoneIdOwners.get(zone.id);
      if (existingOwner !== undefined) {
        addIssue(
          `sceneLayouts.${layout.id}.layout.triggerZones.${zone.id}`,
          `触发区 ID 重复：${zone.id}（已出现在 ${existingOwner}）`,
        );
      } else {
        triggerZoneIdOwners.set(zone.id, layout.id);
      }
      triggerZones.push({ layout, zone });
    }

    const portals = layout.layout.portals ?? [];
    for (const portal of portals) {
      const portalPath = `sceneLayouts.${layout.id}.layout.portals.${portal.id}`;
      const existingOwner = portalIdOwners.get(portal.id);
      if (existingOwner !== undefined) {
        addIssue(
          portalPath,
          `门户 ID 重复：${portal.id}（已出现在 ${existingOwner}）`,
        );
      } else {
        portalIdOwners.set(portal.id, layout.id);
      }
      if (portal.targetLocationId === layout.locationId) {
        addIssue(
          `${portalPath}.targetLocationId`,
          `门户不能指向当前地点：${portal.targetLocationId}`,
        );
      }
      if (!locationById.has(portal.targetLocationId)) {
        addIssue(
          `${portalPath}.targetLocationId`,
          `门户目标地点不存在：${portal.targetLocationId}`,
        );
      }
      const solids = [
        ...layout.layout.geometry.buildings,
        ...layout.layout.geometry.colliders,
      ];
      for (const box of solids) {
        const overlapsX =
          portal.bounds.minX < box.bounds.maxX &&
          portal.bounds.maxX > box.bounds.minX;
        const overlapsZ =
          portal.bounds.minZ < box.bounds.maxZ &&
          portal.bounds.maxZ > box.bounds.minZ;
        const overlapsY =
          portal.bounds.minY < box.bounds.maxY &&
          portal.bounds.maxY > box.bounds.minY;
        if (overlapsX && overlapsZ && overlapsY) {
          addIssue(
            portalPath,
            `门户与 ${box.id} 重叠：${portal.id}`,
          );
          break;
        }
      }
    }
  }

  for (const location of content.locations) {
    const hasLayout = content.sceneLayouts.some(
      (layout) => layout.locationId === location.id,
    );
    if (!hasLayout) {
      addIssue(`locations.${location.id}`, `地点至少需要 1 个场景布局：${location.id}`);
    }
  }

  // 门户校验：目标地点有布局、可从出生点到达、同一布局内门户互不重叠、校园↔室内双向可达。
  const layoutByLocation = new Map<string, SceneLayoutContent>();
  for (const layout of content.sceneLayouts) {
    const existing = layoutByLocation.get(layout.locationId);
    if (!existing || layout.layoutVersion > existing.layoutVersion) {
      layoutByLocation.set(layout.locationId, layout);
    }
  }
  for (const layout of content.sceneLayouts) {
    const portals = layout.layout.portals ?? [];
    for (let i = 0; i < portals.length; i += 1) {
      const portal = portals[i];
      if (!portal) {
        continue;
      }
      const portalPath = `sceneLayouts.${layout.id}.layout.portals.${portal.id}`;
      const targetLayout = layoutByLocation.get(portal.targetLocationId);
      if (!targetLayout && locationById.has(portal.targetLocationId)) {
        addIssue(
          `${portalPath}.targetLocationId`,
          `门户目标地点缺少场景布局：${portal.targetLocationId}`,
        );
      }
      if (
        isBlockedAt(layout.layout, layout.layout.spawn.x, layout.layout.spawn.z)
      ) {
        // spawn blocked already reported above
      } else if (!canReachBounds(layout.layout, portal.bounds)) {
        addIssue(portalPath, `门户从出生点不可达：${portal.id}`);
      }
      for (let j = i + 1; j < portals.length; j += 1) {
        const other = portals[j];
        if (!other) {
          continue;
        }
        const overlapsX =
          portal.bounds.minX < other.bounds.maxX &&
          portal.bounds.maxX > other.bounds.minX;
        const overlapsZ =
          portal.bounds.minZ < other.bounds.maxZ &&
          portal.bounds.maxZ > other.bounds.minZ;
        if (overlapsX && overlapsZ) {
          addIssue(
            portalPath,
            `门户与 ${other.id} 重叠：${portal.id}`,
          );
        }
      }
    }
  }
  // 校园↔室内双向可达：任何带门户的布局，其门户目标地点也必须存在回到当前地点的门户。
  for (const layout of content.sceneLayouts) {
    const portals = layout.layout.portals ?? [];
    for (const portal of portals) {
      const targetLayout = layoutByLocation.get(portal.targetLocationId);
      if (!targetLayout) {
        continue;
      }
      const hasReturn = (targetLayout.layout.portals ?? []).some(
        (item) => item.targetLocationId === layout.locationId,
      );
      if (!hasReturn) {
        addIssue(
          `sceneLayouts.${layout.id}.layout.portals.${portal.id}.targetLocationId`,
          `门户缺少回到当前地点的出口：${portal.id} -> ${portal.targetLocationId}`,
        );
      }
    }
  }

  // 布局兼容区间若覆盖到不同 schema_version 的旧布局，必须有显式映射：
  // 旧布局的 schemaVersion 必须出现在已注册迁移函数列表中，否则拒绝。
  const migratableLayoutVersions = new Set(
    options.migratableLayoutSchemaVersions ??
      LAYOUT_SCHEMA_MIGRATIONS.supportedVersions(),
  );
  for (const layout of content.sceneLayouts) {
    for (const other of content.sceneLayouts) {
      if (
        other.locationId === layout.locationId &&
        other.id !== layout.id &&
        other.layoutVersion >= layout.compatibleFromVersion &&
        other.layoutVersion <= layout.layoutVersion &&
        other.schemaVersion !== layout.schemaVersion &&
        !migratableLayoutVersions.has(other.schemaVersion)
      ) {
        addIssue(
          `sceneLayouts.${layout.id}.compatibleFromVersion`,
          `兼容区间内的布局 ${other.id} 的 schemaVersion=${other.schemaVersion} 与当前 schemaVersion=${layout.schemaVersion} 不同，且未注册 layout schema 迁移函数`,
        );
      }
    }
  }

  const locationSortOrders = new Map<number, string>();
  for (const location of content.locations) {
    const existingId = locationSortOrders.get(location.sortOrder);
    if (existingId !== undefined) {
      addIssue(
        `locations.${location.id}.sortOrder`,
        `location.sortOrder 重复：${location.sortOrder}（与 ${existingId} 冲突）`,
      );
    } else {
      locationSortOrders.set(location.sortOrder, location.id);
    }
  }

  const fragmentSortOrders = new Map<number, string>();
  for (const fragment of content.fragments) {
    const existingId = fragmentSortOrders.get(fragment.sortOrder);
    if (existingId !== undefined) {
      addIssue(
        `fragments.${fragment.id}.sortOrder`,
        `fragment.sortOrder 重复：${fragment.sortOrder}（与 ${existingId} 冲突）`,
      );
    } else {
      fragmentSortOrders.set(fragment.sortOrder, fragment.id);
    }
  }

  const choiceSortKeys = new Map<string, string>();
  for (const choice of content.storyChoices) {
    const key = `${choice.nodeId}:${choice.sortOrder}`;
    const existingId = choiceSortKeys.get(key);
    if (existingId !== undefined) {
      addIssue(
        `storyChoices.${choice.id}.sortOrder`,
        `同一节点下选项 sortOrder 重复：${choice.nodeId} / ${choice.sortOrder}（与 ${existingId} 冲突）`,
      );
    } else {
      choiceSortKeys.set(key, choice.id);
    }
  }

  const choicesByNode = new Map<string, StoryChoiceContent[]>();
  for (const choice of content.storyChoices) {
    const list = choicesByNode.get(choice.nodeId) ?? [];
    list.push(choice);
    choicesByNode.set(choice.nodeId, list);
  }

  for (const node of content.storyNodes) {
    if (node.locationId !== null && !locationById.has(node.locationId)) {
      addIssue(
        `storyNodes.${node.id}.locationId`,
        `节点引用的地点不存在：${node.locationId}`,
      );
    }
    if (node.rewardFragmentId !== null && !fragmentById.has(node.rewardFragmentId)) {
      addIssue(
        `storyNodes.${node.id}.rewardFragmentId`,
        `节点奖励碎片不存在：${node.rewardFragmentId}`,
      );
    }

    const nodeChoices = choicesByNode.get(node.id) ?? [];
    if (node.nodeType === 'story' && nodeChoices.length === 0) {
      addIssue(`storyNodes.${node.id}`, `story 节点至少需要 1 个选项：${node.id}`);
    }
    if (node.nodeType !== 'story' && nodeChoices.length > 0) {
      addIssue(
        `storyNodes.${node.id}`,
        `${node.nodeType} 节点不能有选项：${node.id}（发现 ${nodeChoices.length} 个）`,
      );
    }
  }

  const entryNodeIds = new Set<string>();
  const entryOwners = new Map<string, string>();
  for (const { layout, zone } of triggerZones) {
    const zonePath = `sceneLayouts.${layout.id}.layout.triggerZones.${zone.id}`;
    const entryNode = nodeById.get(zone.entryNodeId);
    if (!entryNode) {
      addIssue(`${zonePath}.entryNodeId`, `入口节点不存在：${zone.entryNodeId}`);
    } else if (entryNode.nodeType !== 'story') {
      addIssue(
        `${zonePath}.entryNodeId`,
        `入口节点必须是 story 类型：${zone.entryNodeId}（实际为 ${entryNode.nodeType}）`,
      );
    }
    entryNodeIds.add(zone.entryNodeId);
    const existingOwner = entryOwners.get(zone.entryNodeId);
    if (existingOwner !== undefined) {
      addIssue(
        `${zonePath}.entryNodeId`,
        `入口节点被多个触发区共用：${zone.entryNodeId}（${existingOwner} 与 ${zone.id}）`,
      );
    } else {
      entryOwners.set(zone.entryNodeId, zone.id);
    }

    const completedNode = nodeById.get(zone.completedNodeId);
    if (!completedNode) {
      addIssue(
        `${zonePath}.completedNodeId`,
        `完成节点不存在：${zone.completedNodeId}`,
      );
    } else if (completedNode.nodeType !== 'completed') {
      addIssue(
        `${zonePath}.completedNodeId`,
        `完成节点必须是 completed 类型：${zone.completedNodeId}（实际为 ${completedNode.nodeType}）`,
      );
    }
    if (isBlockedAt(layout.layout, layout.layout.spawn.x, layout.layout.spawn.z)) {
      addIssue(
        `sceneLayouts.${layout.id}.layout.spawn`,
        `出生点被建筑/碰撞体占用：${layout.id}`,
      );
    } else if (!canReachBounds(layout.layout, zone.bounds)) {
      addIssue(
        zonePath,
        `触发区从出生点不可达：${zone.id}（请检查建筑/碰撞体是否堵住通道）`,
      );
    }
  }
  for (const choice of content.storyChoices) {
    const sourceNode = nodeById.get(choice.nodeId);
    if (!sourceNode) {
      addIssue(`storyChoices.${choice.id}.nodeId`, `选项引用的节点不存在：${choice.nodeId}`);
    }
    if (choice.nextNodeId !== null) {
      const targetNode = nodeById.get(choice.nextNodeId);
      if (!targetNode) {
        addIssue(
          `storyChoices.${choice.id}.nextNodeId`,
          `选项引用的下一节点不存在：${choice.nextNodeId}`,
        );
      } else if (targetNode.nodeType === 'completed') {
        addIssue(
          `storyChoices.${choice.id}.nextNodeId`,
          `选项不能指向 completed 节点：${choice.nextNodeId}`,
        );
      }
      if (entryNodeIds.has(choice.nextNodeId)) {
        addIssue(
          `storyChoices.${choice.id}.nextNodeId`,
          `触发区入口节点不能作为选项目标：${choice.nextNodeId}`,
        );
      }
    }
  }

  // 仅由 story 节点的选项产生跳转边；ending/completed 不应有出边。
  const edgesByNode = new Map<string, string[]>();
  for (const choice of content.storyChoices) {
    const sourceNode = nodeById.get(choice.nodeId);
    if (!sourceNode || sourceNode.nodeType !== 'story' || choice.nextNodeId === null) {
      continue;
    }
    const targetNode = nodeById.get(choice.nextNodeId);
    if (!targetNode || targetNode.nodeType === 'completed') {
      continue;
    }
    const edges = edgesByNode.get(sourceNode.id) ?? [];
    edges.push(targetNode.id);
    edgesByNode.set(sourceNode.id, edges);
  }

  // 有向无环图检查。
  const visitState = new Map<string, 'visiting' | 'visited'>();
  const dfsStack: string[] = [];
  const findCycleFrom = (nodeId: string): string[] | null => {
    visitState.set(nodeId, 'visiting');
    dfsStack.push(nodeId);
    for (const nextNodeId of edgesByNode.get(nodeId) ?? []) {
      const state = visitState.get(nextNodeId);
      if (state === 'visiting') {
        const cycleStart = dfsStack.indexOf(nextNodeId);
        return [...dfsStack.slice(cycleStart), nextNodeId];
      }
      if (state === undefined) {
        const nestedCycle = findCycleFrom(nextNodeId);
        if (nestedCycle !== null) {
          return nestedCycle;
        }
      }
    }
    dfsStack.pop();
    visitState.set(nodeId, 'visited');
    return null;
  };
  let cyclePath: string[] | null = null;
  for (const node of content.storyNodes) {
    if (!visitState.has(node.id)) {
      cyclePath = findCycleFrom(node.id);
      if (cyclePath !== null) {
        break;
      }
    }
  }
  if (cyclePath !== null) {
    addIssue('storyGraph', `剧情图存在循环：${cyclePath.join(' -> ')}`);
  }

  const validRoots = [...entryOwners.keys()]
    .filter((entryNodeId) => nodeById.get(entryNodeId)?.nodeType === 'story')
    .sort();
  const reachableNodeIds = new Set<string>();
  const reachQueue: string[] = [];
  for (const root of validRoots) {
    if (!reachableNodeIds.has(root)) {
      reachableNodeIds.add(root);
      reachQueue.push(root);
    }
  }
  while (reachQueue.length > 0) {
    const current = reachQueue.pop();
    if (current === undefined) {
      continue;
    }
    for (const nextNodeId of edgesByNode.get(current) ?? []) {
      if (!reachableNodeIds.has(nextNodeId)) {
        reachableNodeIds.add(nextNodeId);
        reachQueue.push(nextNodeId);
      }
    }
  }

  for (const node of content.storyNodes) {
    if (
      (node.nodeType === 'story' || node.nodeType === 'ending') &&
      !reachableNodeIds.has(node.id)
    ) {
      addIssue(
        `storyNodes.${node.id}`,
        `${node.nodeType} 节点不可从任何触发区入口到达：${node.id}`,
      );
    }
  }

  // 多入口汇聚限制：不同触发区入口的可达 story 节点集合必须两两不相交。
  const storyNodeOwner = new Map<string, string>();
  for (const root of validRoots) {
    const seen = new Set<string>();
    const stack: string[] = [root];
    while (stack.length > 0) {
      const current = stack.pop();
      if (current === undefined) {
        continue;
      }
      const node = nodeById.get(current);
      if (!node || node.nodeType !== 'story' || seen.has(current)) {
        continue;
      }
      seen.add(current);
      const owner = storyNodeOwner.get(current);
      if (owner !== undefined && owner !== root) {
        addIssue(
          `storyNodes.${current}`,
          `多入口汇聚：story 节点 ${current} 同时可从入口 ${owner} 与 ${root} 到达`,
        );
      } else if (owner === undefined) {
        storyNodeOwner.set(current, root);
      }
      for (const nextNodeId of edgesByNode.get(current) ?? []) {
        const nextNode = nodeById.get(nextNodeId);
        if (nextNode?.nodeType === 'story' && !seen.has(nextNodeId)) {
          stack.push(nextNodeId);
        }
      }
    }
  }

  // 结局节点与结局选项分类（供全局状态传播与最终检查使用）。
  const endingNodes = content.storyNodes.filter((node) => node.nodeType === 'ending');
  for (const endingNode of endingNodes) {
    if (endingNode.endingType === null) {
      addIssue(`storyNodes.${endingNode.id}.endingType`, `ending 节点缺少 endingType：${endingNode.id}`);
    }
  }
  if (!endingNodes.some((node) => node.endingType === 'normal')) {
    addIssue('storyNodes', '缺少普通结局节点（endingType = normal）');
  }
  if (!endingNodes.some((node) => node.endingType === 'true')) {
    addIssue('storyNodes', '缺少真结局节点（endingType = true）');
  }

  const endingChoicesByNode = new Map<string, StoryChoiceContent[]>();
  for (const choice of content.storyChoices) {
    if (choice.nextNodeId === null) {
      continue;
    }
    const targetNode = nodeById.get(choice.nextNodeId);
    if (!targetNode || targetNode.nodeType !== 'ending') {
      continue;
    }
    const sourceNode = nodeById.get(choice.nodeId);
    if (!sourceNode || sourceNode.nodeType !== 'story') {
      continue;
    }
    const list = endingChoicesByNode.get(sourceNode.id) ?? [];
    list.push(choice);
    endingChoicesByNode.set(sourceNode.id, list);
  }

  // 全局可达成传播：状态为 (已游玩触发区入口集合, 已收集碎片集合)。
  // 允许先游玩其他触发区获得碎片，再进入依赖这些碎片的触发区；
  // 每个触发区内仍按 (节点, 碎片集合) 精确传播，并设置状态上限防止指数爆炸。
  const knownFragmentIds = new Set(fragmentById.keys());
  const pathCollectedFragmentIds = new Set<string>();
  const finalNodeAchievableCounts = new Map<string, Set<number>>();
  const reachableEndingIds = new Set<string>();

  let reachabilityStateCount = 0;
  let stateLimitExceeded = false;
  const countReachabilityState = (): boolean => {
    reachabilityStateCount += 1;
    if (reachabilityStateCount > maxReachabilityStates) {
      stateLimitExceeded = true;
      return false;
    }
    return true;
  };

  const fragmentSetKey = (fragments: ReadonlySet<string>): string =>
    [...fragments].sort().join(',');

  const addNodeReward = (
    fragments: ReadonlySet<string>,
    node: StoryNodeContent,
    discovered: Set<string>,
  ): Set<string> => {
    const next = new Set(fragments);
    if (
      node.nodeType !== 'completed' &&
      node.rewardFragmentId !== null &&
      knownFragmentIds.has(node.rewardFragmentId)
    ) {
      if (!next.has(node.rewardFragmentId)) {
        next.add(node.rewardFragmentId);
        discovered.add(node.rewardFragmentId);
      }
    }
    return next;
  };

  interface SceneSimulationResult {
    roamFragmentSets: Map<string, Set<string>>;
    discoveredFragmentIds: Set<string>;
    endingIds: Set<string>;
    finalNodeCounts: Map<string, Set<number>>;
  }
  const sceneSimulationCache = new Map<string, SceneSimulationResult>();

  const simulateScene = (
    rootNodeId: string,
    startFragments: ReadonlySet<string>,
  ): SceneSimulationResult => {
    const cacheKey = `${rootNodeId}|${fragmentSetKey(startFragments)}`;
    const cached = sceneSimulationCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const result: SceneSimulationResult = {
      roamFragmentSets: new Map<string, Set<string>>(),
      discoveredFragmentIds: new Set<string>(startFragments),
      endingIds: new Set<string>(),
      finalNodeCounts: new Map<string, Set<number>>(),
    };
    const rootNode = nodeById.get(rootNodeId);
    if (!rootNode || rootNode.nodeType !== 'story') {
      sceneSimulationCache.set(cacheKey, result);
      return result;
    }

    const initialFragments = addNodeReward(
      startFragments,
      rootNode,
      result.discoveredFragmentIds,
    );
    const localSeen = new Set<string>();
    const localQueue: Array<{ nodeId: string; fragments: Set<string> }> = [];
    const enqueueLocal = (nodeId: string, fragments: Set<string>): void => {
      const stateKey = `${nodeId}|${fragmentSetKey(fragments)}`;
      if (localSeen.has(stateKey)) {
        return;
      }
      localSeen.add(stateKey);
      if (!countReachabilityState()) {
        return;
      }
      localQueue.push({ nodeId, fragments });
    };
    enqueueLocal(rootNodeId, initialFragments);

    while (localQueue.length > 0 && !stateLimitExceeded) {
      const current = localQueue.pop();
      if (!current) {
        continue;
      }
      const node = nodeById.get(current.nodeId);
      if (!node || node.nodeType !== 'story') {
        continue;
      }
      const fragmentCount = current.fragments.size;
      if (endingChoicesByNode.has(node.id)) {
        let counts = result.finalNodeCounts.get(node.id);
        if (!counts) {
          counts = new Set<number>();
          result.finalNodeCounts.set(node.id, counts);
        }
        counts.add(fragmentCount);
      }
      for (const choice of choicesByNode.get(node.id) ?? []) {
        if (!prerequisiteSatisfied(choice.prerequisite, fragmentCount)) {
          continue;
        }
        if (choice.nextNodeId === null) {
          const outcomeKey = fragmentSetKey(current.fragments);
          if (!result.roamFragmentSets.has(outcomeKey)) {
            result.roamFragmentSets.set(outcomeKey, current.fragments);
          }
          continue;
        }
        const target = nodeById.get(choice.nextNodeId);
        if (!target || target.nodeType === 'completed') {
          continue;
        }
        if (target.nodeType === 'ending') {
          result.endingIds.add(target.id);
          // 结局节点自身若带奖励碎片，进入结局时也可获得（用于碎片可获得性判断）。
          addNodeReward(current.fragments, target, result.discoveredFragmentIds);
          continue;
        }
        const nextFragments = addNodeReward(
          current.fragments,
          target,
          result.discoveredFragmentIds,
        );
        enqueueLocal(target.id, nextFragments);
        if (stateLimitExceeded) {
          break;
        }
      }
    }

    if (!stateLimitExceeded) {
      sceneSimulationCache.set(cacheKey, result);
    }
    return result;
  };

  const visitedGlobalStates = new Set<string>();
  const globalQueue: Array<{
    playedEntries: ReadonlySet<string>;
    fragments: Set<string>;
  }> = [];
  const enqueueGlobalState = (
    playedEntries: ReadonlySet<string>,
    fragments: Set<string>,
  ): void => {
    const stateKey = `${[...playedEntries].sort().join(',')}|${fragmentSetKey(fragments)}`;
    if (visitedGlobalStates.has(stateKey)) {
      return;
    }
    visitedGlobalStates.add(stateKey);
    if (!countReachabilityState()) {
      return;
    }
    globalQueue.push({ playedEntries, fragments });
  };
  enqueueGlobalState(new Set<string>(), new Set<string>());

  while (globalQueue.length > 0 && !stateLimitExceeded) {
    const current = globalQueue.pop();
    if (!current) {
      continue;
    }
    for (const root of validRoots) {
      if (current.playedEntries.has(root)) {
        continue;
      }
      const rootNode = nodeById.get(root);
      if (!rootNode || rootNode.nodeType !== 'story') {
        continue;
      }
      const scene = simulateScene(root, current.fragments);
      for (const fragmentId of scene.discoveredFragmentIds) {
        pathCollectedFragmentIds.add(fragmentId);
      }
      for (const endingId of scene.endingIds) {
        reachableEndingIds.add(endingId);
      }
      for (const [nodeId, counts] of scene.finalNodeCounts) {
        let targetCounts = finalNodeAchievableCounts.get(nodeId);
        if (!targetCounts) {
          targetCounts = new Set<number>();
          finalNodeAchievableCounts.set(nodeId, targetCounts);
        }
        for (const count of counts) {
          targetCounts.add(count);
        }
      }
      const nextPlayedEntries = new Set(current.playedEntries);
      nextPlayedEntries.add(root);
      for (const fragments of scene.roamFragmentSets.values()) {
        enqueueGlobalState(nextPlayedEntries, fragments);
        if (stateLimitExceeded) {
          break;
        }
      }
      if (stateLimitExceeded) {
        break;
      }
    }
  }

  if (stateLimitExceeded) {
    addIssue(
      'storyGraph',
      `剧情可达状态数超过上限 ${maxReachabilityStates}，已中止传播；请减少分支/碎片或拆分内容`,
    );
  }

  // 碎片可获得性以实际可达路径上出现过的碎片为准（避免仅结构可达但被前置条件挡住）。
  for (const fragment of content.fragments) {
    if (!pathCollectedFragmentIds.has(fragment.id)) {
      addIssue(
        `fragments.${fragment.id}`,
        `碎片不可获得：${fragment.id} 没有由任何实际可达路径发放`,
      );
    }
  }

  for (const [nodeId, endingChoices] of endingChoicesByNode) {
    const achievableCountsSet = finalNodeAchievableCounts.get(nodeId);
    if (!achievableCountsSet) {
      continue;
    }
    const achievableCounts = [...achievableCountsSet].sort(
      (left, right) => left - right,
    );
    let missingReported = false;
    let multipleReported = false;
    for (const count of achievableCounts) {
      const availableChoices = endingChoices.filter((choice) =>
        prerequisiteSatisfied(choice.prerequisite, count),
      );
      if (availableChoices.length === 0 && !missingReported) {
        missingReported = true;
        addIssue(
          `storyNodes.${nodeId}`,
          `最终节点在实际可达碎片数为 ${count} 时没有可用结局选项：${nodeId}`,
        );
      }
      if (availableChoices.length > 1 && !multipleReported) {
        multipleReported = true;
        addIssue(
          `storyNodes.${nodeId}`,
          `最终节点结局选项不互斥：实际可达碎片数为 ${count} 时可用选项为 ${availableChoices
            .map((choice) => choice.id)
            .join(', ')}`,
        );
      }
      if (missingReported && multipleReported) {
        break;
      }
    }
  }

  for (const endingNode of endingNodes) {
    if (!reachableEndingIds.has(endingNode.id)) {
      addIssue(
        `storyNodes.${endingNode.id}`,
        `结局节点 ${endingNode.id} 在实际可达路径上没有可用入口选项`,
      );
    }
  }

  return issues;
}

export function validateStoryPackageData(
  manifestData: unknown,
  contentData: unknown,
  options: StoryGraphValidationOptions = {},
): StoryValidationResult {
  const manifestResult = manifestSchema.safeParse(manifestData);
  const contentResult = storyContentSchema.safeParse(contentData);

  const issues: StoryValidationIssue[] = [];
  if (!manifestResult.success) {
    issues.push(...formatZodIssues(manifestResult.error));
  }
  if (!contentResult.success) {
    issues.push(...formatZodIssues(contentResult.error));
  }
  if (!manifestResult.success || !contentResult.success) {
    return { ok: false, issues };
  }

  const parsedLayouts: SceneLayoutContent[] = [];
  const layoutIssues: StoryValidationIssue[] = [];
  for (const layout of contentResult.data.sceneLayouts) {
    const layoutSchema = getLayoutContentSchema(layout.schemaVersion);
    if (!layoutSchema) {
      layoutIssues.push({
        path: `sceneLayouts.${layout.id}.schemaVersion`,
        message: `不支持的布局 schemaVersion：${layout.schemaVersion}`,
      });
      continue;
    }
    // 旧 schemaVersion 只有在注册了到当前版本的显式迁移函数时才允许进入内容包，
    // 迁移结果必须通过当前版本 schema 校验；内容包仍按声明版本落库供旧存档引用。
    let layoutData: unknown = layout.layout;
    if (LAYOUT_SCHEMA_MIGRATIONS.needsMigration(layout.schemaVersion)) {
      if (!LAYOUT_SCHEMA_MIGRATIONS.hasMigration(layout.schemaVersion)) {
        layoutIssues.push({
          path: `sceneLayouts.${layout.id}.schemaVersion`,
          message: `布局 schemaVersion ${layout.schemaVersion} 未注册迁移函数，无法升级到当前版本 ${CURRENT_LAYOUT_SCHEMA_VERSION}`,
        });
        continue;
      }
      try {
        layoutData = LAYOUT_SCHEMA_MIGRATIONS.migrate(
          layout.schemaVersion,
          layout.layout,
        );
      } catch {
        layoutIssues.push({
          path: `sceneLayouts.${layout.id}.schemaVersion`,
          message: `布局 schemaVersion ${layout.schemaVersion} 迁移到当前版本失败`,
        });
        continue;
      }
    }
    const currentSchema = getLayoutContentSchema(CURRENT_LAYOUT_SCHEMA_VERSION);
    const validationSchema =
      layout.schemaVersion === CURRENT_LAYOUT_SCHEMA_VERSION
        ? layoutSchema
        : currentSchema;
    if (!validationSchema) {
      layoutIssues.push({
        path: `sceneLayouts.${layout.id}.schemaVersion`,
        message: `不支持的布局 schemaVersion：${CURRENT_LAYOUT_SCHEMA_VERSION}`,
      });
      continue;
    }
    const layoutResult = validationSchema.safeParse(layoutData);
    if (!layoutResult.success) {
      layoutIssues.push(
        ...formatZodIssues(
          layoutResult.error,
          `sceneLayouts.${layout.id}.layout`,
        ),
      );
      continue;
    }
    parsedLayouts.push({ ...layout, layout: layoutResult.data });
  }
  if (layoutIssues.length > 0) {
    return { ok: false, issues: layoutIssues };
  }

  const content: StoryContent = {
    locations: contentResult.data.locations,
    fragments: contentResult.data.fragments,
    sceneLayouts: parsedLayouts,
    storyNodes: contentResult.data.storyNodes,
    storyChoices: contentResult.data.storyChoices,
  };

  const graphIssues = validateStoryGraph(content, options);
  if (graphIssues.length > 0) {
    return { ok: false, issues: graphIssues };
  }

  return {
    ok: true,
    manifest: manifestResult.data,
    content,
  };
}
