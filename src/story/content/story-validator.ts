import type { ZodError } from 'zod';
import {
  manifestSchema,
  SUPPORTED_LAYOUT_SCHEMA_VERSIONS,
  type StoryManifest,
} from './manifest';
import {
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

function formatZodIssues(error: ZodError): StoryValidationIssue[] {
  return error.issues.map((issue) => ({
    path: issue.path.map((segment) => String(segment)).join('.') || '(root)',
    message: issue.message,
  }));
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

/**
 * 校验已经通过 zod 的剧情内容包的图结构、引用与可达成规则。
 * 纯函数，不依赖 Nest/TypeORM/文件系统。
 */
export function validateStoryGraph(content: StoryContent): StoryValidationIssue[] {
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

    if (!SUPPORTED_LAYOUT_SCHEMA_VERSIONS.includes(layout.schemaVersion)) {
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
  }

  for (const location of content.locations) {
    const hasLayout = content.sceneLayouts.some(
      (layout) => layout.locationId === location.id,
    );
    if (!hasLayout) {
      addIssue(`locations.${location.id}`, `地点至少需要 1 个场景布局：${location.id}`);
    }
  }

  // 布局兼容区间若覆盖到不同 schema_version 的旧布局，必须有显式映射；当前 schemaVersion 支持集内没有跨版本映射。
  for (const layout of content.sceneLayouts) {
    for (const other of content.sceneLayouts) {
      if (
        other.locationId === layout.locationId &&
        other.id !== layout.id &&
        other.layoutVersion >= layout.compatibleFromVersion &&
        other.layoutVersion <= layout.layoutVersion &&
        other.schemaVersion !== layout.schemaVersion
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

  // 碎片可获得性。
  const obtainableFragmentIds = new Set<string>();
  for (const node of content.storyNodes) {
    if (
      node.nodeType === 'completed' ||
      node.rewardFragmentId === null ||
      !reachableNodeIds.has(node.id) ||
      !fragmentById.has(node.rewardFragmentId)
    ) {
      continue;
    }
    obtainableFragmentIds.add(node.rewardFragmentId);
  }
  for (const fragment of content.fragments) {
    if (!obtainableFragmentIds.has(fragment.id)) {
      addIssue(
        `fragments.${fragment.id}`,
        `碎片不可获得：${fragment.id} 没有由任何可达节点发放`,
      );
    }
  }
  const maxReachableFragmentCount = obtainableFragmentIds.size;

  // 结局规则。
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
  const endingChoiceTargets: Array<{
    choice: StoryChoiceContent;
    sourceNodeId: string;
    endingNodeId: string;
  }> = [];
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
    endingChoiceTargets.push({
      choice,
      sourceNodeId: sourceNode.id,
      endingNodeId: targetNode.id,
    });
  }

  for (const [nodeId, endingChoices] of endingChoicesByNode) {
    let missingReported = false;
    let multipleReported = false;
    for (let count = 0; count <= maxReachableFragmentCount; count += 1) {
      const availableChoices = endingChoices.filter((choice) =>
        prerequisiteSatisfied(choice.prerequisite, count),
      );
      if (availableChoices.length === 0 && !missingReported) {
        missingReported = true;
        addIssue(
          `storyNodes.${nodeId}`,
          `最终节点在碎片数为 ${count} 时没有可用结局选项：${nodeId}`,
        );
      }
      if (availableChoices.length > 1 && !multipleReported) {
        multipleReported = true;
        addIssue(
          `storyNodes.${nodeId}`,
          `最终节点结局选项不互斥：碎片数为 ${count} 时可用选项为 ${availableChoices
            .map((choice) => choice.id)
            .join(', ')}`,
        );
      }
      if (missingReported && multipleReported) {
        break;
      }
    }
  }

  const conditionallyReachableEndingIds = new Set<string>();
  for (const info of endingChoiceTargets) {
    if (!reachableNodeIds.has(info.sourceNodeId)) {
      continue;
    }
    for (let count = 0; count <= maxReachableFragmentCount; count += 1) {
      if (prerequisiteSatisfied(info.choice.prerequisite, count)) {
        conditionallyReachableEndingIds.add(info.endingNodeId);
        break;
      }
    }
  }
  for (const endingNode of endingNodes) {
    if (!conditionallyReachableEndingIds.has(endingNode.id)) {
      addIssue(
        `storyNodes.${endingNode.id}`,
        `结局节点 ${endingNode.id} 在可达碎片数范围 0-${maxReachableFragmentCount} 内没有可用入口选项`,
      );
    }
  }

  return issues;
}

export function validateStoryPackageData(
  manifestData: unknown,
  contentData: unknown,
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

  const graphIssues = validateStoryGraph(contentResult.data);
  if (graphIssues.length > 0) {
    return { ok: false, issues: graphIssues };
  }

  return {
    ok: true,
    manifest: manifestResult.data,
    content: contentResult.data,
  };
}
