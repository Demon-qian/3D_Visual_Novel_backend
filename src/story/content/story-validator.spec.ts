import type { StoryManifest } from './manifest';
import type {
  StoryChoiceContent,
  StoryContent,
  StoryNodeContent,
} from './story-schema';
import {
  validateStoryPackageData,
  type StoryGraphValidationOptions,
  type StoryValidationIssue,
} from './story-validator';

function validManifest(): StoryManifest {
  return {
    schemaVersion: 1,
    contentVersion: '1.0.0',
    compatibleFromVersion: '1.0.0',
  };
}

function validContent(): StoryContent {
  return {
    locations: [
      {
        id: 'loc_a',
        name: '地点 A',
        description: null,
        sortOrder: 1,
      },
    ],
    fragments: [
      {
        id: 'frag_a',
        name: '碎片 A',
        description: null,
        sortOrder: 1,
      },
    ],
    sceneLayouts: [
      {
        id: 'layout_a_v1',
        locationId: 'loc_a',
        layoutVersion: 1,
        schemaVersion: 1,
        compatibleFromVersion: 1,
        layout: {
          spawn: { x: 0, y: 0, z: 0, yaw: 0 },
          geometry: { buildings: [], colliders: [] },
          triggerZones: [
            {
              id: 'zone_a',
              bounds: {
                minX: -1,
                minY: 0,
                minZ: -1,
                maxX: 1,
                maxY: 2,
                maxZ: 1,
              },
              prompt: '查看公告栏',
              entryNodeId: 'node_entry',
              completedNodeId: 'node_done',
            },
          ],
          portals: [],
        },
      },
    ],
    storyNodes: [
      {
        id: 'node_entry',
        locationId: 'loc_a',
        nodeType: 'story',
        endingType: null,
        speaker: null,
        text: '入口剧情',
        rewardFragmentId: null,
      },
      {
        id: 'node_gain',
        locationId: 'loc_a',
        nodeType: 'story',
        endingType: null,
        speaker: null,
        text: '获得碎片的剧情',
        rewardFragmentId: 'frag_a',
      },
      {
        id: 'node_final',
        locationId: 'loc_a',
        nodeType: 'story',
        endingType: null,
        speaker: null,
        text: '最终节点',
        rewardFragmentId: null,
      },
      {
        id: 'ending_normal',
        locationId: 'loc_a',
        nodeType: 'ending',
        endingType: 'normal',
        speaker: null,
        text: '普通结局',
        rewardFragmentId: null,
      },
      {
        id: 'ending_true',
        locationId: 'loc_a',
        nodeType: 'ending',
        endingType: 'true',
        speaker: null,
        text: '真结局',
        rewardFragmentId: null,
      },
      {
        id: 'node_done',
        locationId: 'loc_a',
        nodeType: 'completed',
        endingType: null,
        speaker: null,
        text: '已查看',
        rewardFragmentId: null,
      },
    ],
    storyChoices: [
      {
        id: 'choice_entry_gain',
        nodeId: 'node_entry',
        text: '取下纸条',
        nextNodeId: 'node_gain',
        sortOrder: 0,
        prerequisite: null,
      },
      {
        id: 'choice_entry_skip',
        nodeId: 'node_entry',
        text: '只是看看',
        nextNodeId: 'node_final',
        sortOrder: 1,
        prerequisite: null,
      },
      {
        id: 'choice_gain_continue',
        nodeId: 'node_gain',
        text: '收起纸条',
        nextNodeId: 'node_final',
        sortOrder: 0,
        prerequisite: null,
      },
      {
        id: 'choice_final_true',
        nodeId: 'node_final',
        text: '推开门',
        nextNodeId: 'ending_true',
        sortOrder: 0,
        prerequisite: { type: 'fragment_count', op: 'gte', value: 1 },
      },
      {
        id: 'choice_final_normal',
        nodeId: 'node_final',
        text: '离开',
        nextNodeId: 'ending_normal',
        sortOrder: 1,
        prerequisite: { type: 'fragment_count', op: 'lt', value: 1 },
      },
    ],
  };
}

function must<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('测试 fixture 缺少预期数据');
  }
  return value;
}

function findNode(content: StoryContent, id: string): StoryNodeContent {
  return must(content.storyNodes.find((node) => node.id === id));
}

function findChoice(content: StoryContent, id: string): StoryChoiceContent {
  return must(content.storyChoices.find((choice) => choice.id === id));
}

function expectInvalid(
  manifest: unknown,
  content: unknown,
  options?: StoryGraphValidationOptions,
): StoryValidationIssue[] {
  const result = validateStoryPackageData(manifest, content, options);
  expect(result.ok).toBe(false);
  if (result.ok) {
    throw new Error('预期校验失败，但实际通过');
  }
  return result.issues;
}

function issueText(issues: StoryValidationIssue[]): string {
  return issues.map((issue) => `${issue.path}: ${issue.message}`).join('\n');
}

function expectIssue(issues: StoryValidationIssue[], pattern: RegExp): void {
  expect(issueText(issues)).toMatch(pattern);
}

describe('portal validation', () => {
  function contentWithPortals(): StoryContent {
    const content = validContent();
    const secondLocation = {
      id: 'loc_b',
      name: '地点 B',
      description: null,
      sortOrder: 2,
    };
    content.locations.push(secondLocation);
    const layoutB = structuredClone(must(content.sceneLayouts[0]));
    layoutB.id = 'layout_b_v1';
    layoutB.locationId = 'loc_b';
    const zoneB = must(layoutB.layout.triggerZones[0]);
    zoneB.id = 'zone_b';
    zoneB.entryNodeId = 'node_b_entry';
    zoneB.completedNodeId = 'node_b_done';
    layoutB.layout.portals = [];
    content.sceneLayouts.push(layoutB);
    const layoutA = must(content.sceneLayouts[0]);
    layoutA.layout.portals = [
      {
        id: 'portal_a_to_b',
        bounds: { minX: 2, minY: 0, minZ: 2, maxX: 3, maxY: 2, maxZ: 3 },
        prompt: '前往 B',
        targetLocationId: 'loc_b',
      },
    ];
    layoutB.layout.portals = [
      {
        id: 'portal_b_to_a',
        bounds: { minX: 2, minY: 0, minZ: 2, maxX: 3, maxY: 2, maxZ: 3 },
        prompt: '返回 A',
        targetLocationId: 'loc_a',
      },
    ];
    content.storyNodes.push(
      {
        id: 'node_b_entry',
        locationId: 'loc_b',
        nodeType: 'story',
        endingType: null,
        speaker: null,
        text: 'B 入口',
        rewardFragmentId: null,
      },
      {
        id: 'node_b_done',
        locationId: 'loc_b',
        nodeType: 'completed',
        endingType: null,
        speaker: null,
        text: 'B 完成',
        rewardFragmentId: null,
      },
    );
    content.storyChoices.push({
      id: 'choice_b_entry_ok',
      nodeId: 'node_b_entry',
      text: '知道了',
      nextNodeId: null,
      sortOrder: 0,
      prerequisite: null,
    });
    return content;
  }

  it('accepts bidirectional non-overlapping portals reachable from spawn', () => {
    const result = validateStoryPackageData(
      validManifest(),
      contentWithPortals(),
    );
    expect(result.ok).toBe(true);
  });

  it('rejects a portal targeting a missing location or itself', () => {
    const missing = contentWithPortals();
    must(must(missing.sceneLayouts[0]).layout.portals[0]).targetLocationId =
      'loc_missing';
    expectIssue(expectInvalid(validManifest(), missing), /目标地点不存在/);

    const self = contentWithPortals();
    must(must(self.sceneLayouts[0]).layout.portals[0]).targetLocationId =
      'loc_a';
    expectIssue(expectInvalid(validManifest(), self), /不能指向当前地点/);
  });

  it('rejects duplicate portal ids across layouts', () => {
    const content = contentWithPortals();
    const layoutB = must(content.sceneLayouts[1]);
    must(layoutB.layout.portals[0]).id = 'portal_a_to_b';
    expectIssue(expectInvalid(validManifest(), content), /门户 ID 重复/);
  });

  it('rejects portals overlapping solids or overlapping each other', () => {
    const overlappingSolid = contentWithPortals();
    const layoutA = must(overlappingSolid.sceneLayouts[0]);
    layoutA.layout.geometry.buildings.push({
      id: 'blocking_box',
      type: 'box',
      bounds: { minX: 2, minY: 0, minZ: 2, maxX: 3, maxY: 2, maxZ: 3 },
    });
    expectIssue(
      expectInvalid(validManifest(), overlappingSolid),
      /门户与 blocking_box 重叠/,
    );

    const overlappingPortals = contentWithPortals();
    const layoutA2 = must(overlappingPortals.sceneLayouts[0]);
    layoutA2.layout.portals.push({
      id: 'portal_a_second',
      bounds: { minX: 2.1, minY: 0, minZ: 2.1, maxX: 3, maxY: 2, maxZ: 3 },
      prompt: '另一个入口',
      targetLocationId: 'loc_b',
    });
    expectIssue(
      expectInvalid(validManifest(), overlappingPortals),
      /门户与 portal_a_second 重叠/,
    );

    const overlappingZone = contentWithPortals();
    const layoutA3 = must(overlappingZone.sceneLayouts[0]);
    layoutA3.layout.portals[0]!.bounds = {
      minX: -1,
      minY: 0,
      minZ: -1,
      maxX: 1,
      maxY: 2,
      maxZ: 1,
    };
    expectIssue(
      expectInvalid(validManifest(), overlappingZone),
      /门户与触发区 zone_a 重叠/,
    );
  });

  it('rejects an unreachable portal and a portal without a return exit', () => {
    const blocked = contentWithPortals();
    const layoutA = must(blocked.sceneLayouts[0]);
    layoutA.layout.geometry.colliders.push({
      id: 'wall',
      type: 'box',
      bounds: { minX: -10, minY: 0, minZ: 0.4, maxX: 10, maxY: 2, maxZ: 0.6 },
    });
    expectIssue(expectInvalid(validManifest(), blocked), /门户从出生点不可达/);

    const wrongHeight = contentWithPortals();
    const layoutAHeight = must(wrongHeight.sceneLayouts[0]);
    layoutAHeight.layout.portals[0]!.bounds = {
      minX: 2,
      minY: 3,
      minZ: 2,
      maxX: 3,
      maxY: 4,
      maxZ: 3,
    };
    expectIssue(
      expectInvalid(validManifest(), wrongHeight),
      /门户从出生点不可达/,
    );

    const oneWay = contentWithPortals();
    const layoutB = must(oneWay.sceneLayouts[1]);
    layoutB.layout.portals = [];
    expectIssue(
      expectInvalid(validManifest(), oneWay),
      /门户缺少回到当前地点的出口/,
    );
  });
});

describe('story content validation', () => {
  describe('positive cases', () => {
    it('accepts the minimal valid package with a same-entry diamond', () => {
      const result = validateStoryPackageData(validManifest(), validContent());

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.manifest.contentVersion).toBe('1.0.0');
        expect(result.content.locations).toHaveLength(1);
      }
    });

    it('accepts distinct trigger entries that share only ending nodes', () => {
      const content = validContent();
      const location = structuredClone(must(content.locations[0]));
      location.id = 'loc_b';
      location.name = '地点 B';
      location.sortOrder = 2;
      content.locations.push(location);

      const layout = structuredClone(must(content.sceneLayouts[0]));
      layout.id = 'layout_b_v1';
      layout.locationId = 'loc_b';
      const zone = must(layout.layout.triggerZones[0]);
      zone.id = 'zone_b';
      zone.entryNodeId = 'node_b_entry';
      content.sceneLayouts.push(layout);

      content.storyNodes.push({
        id: 'node_b_entry',
        locationId: 'loc_b',
        nodeType: 'story',
        endingType: null,
        speaker: null,
        text: '地点 B 的入口',
        rewardFragmentId: null,
      });
      content.storyChoices.push(
        {
          id: 'choice_b_true',
          nodeId: 'node_b_entry',
          text: '进入真结局',
          nextNodeId: 'ending_true',
          sortOrder: 0,
          prerequisite: { type: 'fragment_count', op: 'gte', value: 1 },
        },
        {
          id: 'choice_b_normal',
          nodeId: 'node_b_entry',
          text: '进入普通结局',
          nextNodeId: 'ending_normal',
          sortOrder: 1,
          prerequisite: { type: 'fragment_count', op: 'lt', value: 1 },
        },
      );

      const result = validateStoryPackageData(validManifest(), content);

      expect(result.ok).toBe(true);
    });

    it('accepts the same ID in different content namespaces (per-type uniqueness)', () => {
      const content = validContent();
      must(content.fragments[0]).id = 'loc_a';
      findNode(content, 'node_gain').rewardFragmentId = 'loc_a';
      findChoice(content, 'choice_entry_gain').id = 'node_entry';

      const result = validateStoryPackageData(validManifest(), content);

      expect(result.ok).toBe(true);
    });

    it('accepts a later trigger zone whose ending condition depends on a fragment from an earlier zone', () => {
      const content = validContent();
      const layout = must(content.sceneLayouts[0]);
      const secondZone = structuredClone(must(layout.layout.triggerZones[0]));
      secondZone.id = 'zone_b';
      secondZone.entryNodeId = 'node_final';
      secondZone.prompt = '进入最终场景';
      layout.layout.triggerZones.push(secondZone);

      content.storyNodes = content.storyNodes.filter((node) =>
        ['node_entry', 'node_final', 'ending_normal', 'ending_true', 'node_done'].includes(
          node.id,
        ),
      );
      findNode(content, 'node_entry').rewardFragmentId = 'frag_a';
      content.storyChoices = [
        {
          id: 'choice_zone1_end',
          nodeId: 'node_entry',
          text: '收起纸条',
          nextNodeId: null,
          sortOrder: 0,
          prerequisite: null,
        },
        {
          id: 'choice_final_true',
          nodeId: 'node_final',
          text: '推开门',
          nextNodeId: 'ending_true',
          sortOrder: 0,
          prerequisite: { type: 'fragment_count', op: 'gte', value: 1 },
        },
        {
          id: 'choice_final_normal',
          nodeId: 'node_final',
          text: '离开',
          nextNodeId: 'ending_normal',
          sortOrder: 1,
          prerequisite: { type: 'fragment_count', op: 'lt', value: 1 },
        },
      ];

      const result = validateStoryPackageData(validManifest(), content);

      expect(result.ok).toBe(true);
    });

    it('validates a multi-fragment chain without unbounded state growth', () => {
      const content = validContent();
      content.fragments = Array.from({ length: 8 }, (_, index) => ({
        id: `frag_multi_${index}`,
        name: `多碎片 ${index}`,
        description: null,
        sortOrder: index + 1,
      }));
      content.storyNodes = [
        {
          id: 'node_entry',
          locationId: 'loc_a',
          nodeType: 'story',
          endingType: null,
          speaker: null,
          text: '起点',
          rewardFragmentId: 'frag_multi_0',
        },
        ...Array.from({ length: 7 }, (_, index) => {
          const step = index + 1;
          return {
            id: `node_step_${step}`,
            locationId: 'loc_a',
            nodeType: 'story' as const,
            endingType: null,
            speaker: null,
            text: `步骤 ${step}`,
            rewardFragmentId: `frag_multi_${step}`,
          };
        }),
        {
          id: 'node_final',
          locationId: 'loc_a',
          nodeType: 'story',
          endingType: null,
          speaker: null,
          text: '最终节点',
          rewardFragmentId: null,
        },
        {
          id: 'ending_normal',
          locationId: 'loc_a',
          nodeType: 'ending',
          endingType: 'normal',
          speaker: null,
          text: '普通结局',
          rewardFragmentId: null,
        },
        {
          id: 'ending_true',
          locationId: 'loc_a',
          nodeType: 'ending',
          endingType: 'true',
          speaker: null,
          text: '真结局',
          rewardFragmentId: null,
        },
        {
          id: 'node_done',
          locationId: 'loc_a',
          nodeType: 'completed',
          endingType: null,
          speaker: null,
          text: '已完成',
          rewardFragmentId: null,
        },
      ];
      content.storyChoices = [
        {
          id: 'choice_entry_chain',
          nodeId: 'node_entry',
          text: '收集碎片',
          nextNodeId: 'node_step_1',
          sortOrder: 0,
          prerequisite: null,
        },
        {
          id: 'choice_entry_skip',
          nodeId: 'node_entry',
          text: '直接结束',
          nextNodeId: 'node_final',
          sortOrder: 1,
          prerequisite: null,
        },
        ...Array.from({ length: 7 }, (_, index) => {
          const step = index + 1;
          return {
            id: `choice_step_${step}`,
            nodeId: `node_step_${step}`,
            text: '继续',
            nextNodeId: step === 7 ? 'node_final' : `node_step_${step + 1}`,
            sortOrder: 0,
            prerequisite: null,
          };
        }),
        {
          id: 'choice_final_true',
          nodeId: 'node_final',
          text: '真结局',
          nextNodeId: 'ending_true',
          sortOrder: 0,
          prerequisite: { type: 'fragment_count', op: 'gte', value: 8 },
        },
        {
          id: 'choice_final_normal',
          nodeId: 'node_final',
          text: '普通结局',
          nextNodeId: 'ending_normal',
          sortOrder: 1,
          prerequisite: { type: 'fragment_count', op: 'lt', value: 8 },
        },
      ];

      const result = validateStoryPackageData(validManifest(), content);

      expect(result.ok).toBe(true);
    });
  });

  describe('manifest validation', () => {
    it.each([
      ['unknown field', { ...validManifest(), unexpected: true }],
      ['missing field', { schemaVersion: 1, contentVersion: '1.0.0' }],
      ['invalid semver', { ...validManifest(), contentVersion: '1.0' }],
      ['invalid compatibleFromVersion', { ...validManifest(), compatibleFromVersion: 'v1.0.0' }],
      [
        'compatibleFromVersion greater than contentVersion',
        { ...validManifest(), contentVersion: '1.0.0', compatibleFromVersion: '1.0.1' },
      ],
      ['unsupported schemaVersion', { ...validManifest(), schemaVersion: 2 }],
    ])('rejects invalid manifest: %s', (_name, manifest) => {
      const issues = expectInvalid(manifest, validContent());
      expect(issues.length).toBeGreaterThan(0);
    });
  });

  describe('schema validation', () => {
    it.each(['Loc_A', 'loc-a', 'loc a', 'a'.repeat(65)])(
      'rejects invalid business ID %p',
      (invalidId) => {
        const content = validContent();
        must(content.locations[0]).id = invalidId;

        expectInvalid(validManifest(), content);
      },
    );

    it('rejects endingType mismatch on story/ending nodes', () => {
      const storyWithEndingType = validContent();
      findNode(storyWithEndingType, 'node_entry').endingType = 'normal';

      const endingWithoutType = validContent();
      findNode(endingWithoutType, 'ending_normal').endingType = null;

      expectInvalid(validManifest(), storyWithEndingType);
      expectInvalid(validManifest(), endingWithoutType);
    });

    it('rejects rewardFragmentId on a completed node', () => {
      const content = validContent();
      findNode(content, 'node_done').rewardFragmentId = 'frag_a';

      expectInvalid(validManifest(), content);
    });

    it.each([
      ['unknown type', { type: 'node_count', op: 'gte', value: 1 }],
      ['unknown op', { type: 'fragment_count', op: 'gt', value: 1 }],
      ['negative value', { type: 'fragment_count', op: 'gte', value: -1 }],
      ['free expression string', 'fragment_count >= 1'],
      [
        'extra expression field',
        { type: 'fragment_count', op: 'gte', value: 1, expression: 'x' },
      ],
    ])('rejects invalid prerequisite: %s', (_name, prerequisite) => {
      const baseChoice = must(validContent().storyChoices[0]);
      const rawContent = {
        ...validContent(),
        storyChoices: [
          {
            ...baseChoice,
            id: 'choice_bad_prerequisite',
            prerequisite,
          },
        ],
      };

      expectInvalid(validManifest(), rawContent);
    });

    it('rejects invalid trigger bounds', () => {
      const content = validContent();
      must(must(content.sceneLayouts[0]).layout.triggerZones[0]).bounds.maxX = -1;

      expectInvalid(validManifest(), content);
    });

    it('rejects compatibleFromVersion greater than layoutVersion', () => {
      const content = validContent();
      must(content.sceneLayouts[0]).compatibleFromVersion = 2;

      expectInvalid(validManifest(), content);
    });

    it('rejects a layout with no trigger zones', () => {
      const content = validContent();
      must(content.sceneLayouts[0]).layout.triggerZones = [];

      expectInvalid(validManifest(), content);
    });

    it('rejects unsupported layout schemaVersion', () => {
      const content = validContent();
      must(content.sceneLayouts[0]).schemaVersion = 2;

      const issues = expectInvalid(validManifest(), content);
      expectIssue(issues, /不支持的布局 schemaVersion：2/);
    });
  });

  describe('geometry schema v1', () => {
    const createRawContent = (geometry: unknown): unknown => {
      const base = validContent();
      const layout = must(base.sceneLayouts[0]);
      return {
        ...base,
        sceneLayouts: [
          {
            ...layout,
            layout: {
              ...layout.layout,
              geometry,
            },
          },
        ],
      };
    };

    // 远离出生点 (0,0,0) 与触发区，避免触发可达性/出生点占用校验
    const bounds = {
      minX: 4,
      minY: 0,
      minZ: 4,
      maxX: 5,
      maxY: 2,
      maxZ: 5,
    };
    const validBuilding = { id: 'building_1', type: 'box', bounds };
    const validCollider = { id: 'collider_1', type: 'box', bounds };

    it('accepts valid v1 building and collider boxes', () => {
      const geometry = {
        buildings: [validBuilding],
        colliders: [validCollider],
      };

      expect(
        validateStoryPackageData(validManifest(), createRawContent(geometry)).ok,
      ).toBe(true);
    });

    it('rejects unknown fields, missing required fields and invalid box values', () => {
      const invalidGeometries: unknown[] = [
        { buildings: [{ type: 'box', bounds }], colliders: [] },
        { buildings: [{ id: 'building_1', bounds }], colliders: [] },
        { buildings: [{ id: 'building_1', type: 'box' }], colliders: [] },
        { buildings: [{ ...validBuilding, type: 'sphere' }], colliders: [] },
        { buildings: [{ ...validBuilding, color: '#ffffff' }], colliders: [] },
        {
          buildings: [
            { ...validBuilding, bounds: { ...bounds, minX: 5, maxX: 5 } },
          ],
          colliders: [],
        },
        { buildings: ['not-an-object'], colliders: [] },
        { buildings: [], colliders: [{ id: 'collider_1', type: 'box' }] },
        { buildings: [], colliders: [{ ...validCollider, extra: true }] },
      ];

      for (const geometry of invalidGeometries) {
        const issues = expectInvalid(
          validManifest(),
          createRawContent(geometry),
        );
        expect(issues.length).toBeGreaterThan(0);
      }
    });
  });

  describe('layout reachability', () => {
    const layoutWith = (
      geometry: unknown,
      triggerZone: Record<string, unknown>,
    ): unknown => {
      const base = validContent();
      const layout = must(base.sceneLayouts[0]);
      return {
        ...base,
        sceneLayouts: [
          {
            ...layout,
            layout: {
              ...layout.layout,
              geometry,
              triggerZones: [
                {
                  id: 'zone_a',
                  bounds: { minX: 0, minY: 0, minZ: 6, maxX: 2, maxY: 2, maxZ: 8 },
                  prompt: '查看公告栏',
                  entryNodeId: 'node_entry',
                  completedNodeId: 'node_done',
                  ...triggerZone,
                },
              ],
            },
          },
        ],
      };
    };

    it('accepts a layout whose trigger zone is reachable from spawn', () => {
      const raw = layoutWith({ buildings: [], colliders: [] }, {});
      const result = validateStoryPackageData(validManifest(), raw);

      expect(result.ok).toBe(true);
    });

    it('rejects a trigger zone enclosed by colliders', () => {
      const raw = layoutWith(
        {
          buildings: [],
          colliders: [
            { id: 'wall_west', type: 'box', bounds: { minX: -1, minY: 0, minZ: 5, maxX: 0, maxY: 3, maxZ: 9 } },
            { id: 'wall_east', type: 'box', bounds: { minX: 2, minY: 0, minZ: 5, maxX: 3, maxY: 3, maxZ: 9 } },
            { id: 'wall_south', type: 'box', bounds: { minX: -1, minY: 0, minZ: 5, maxX: 3, maxY: 3, maxZ: 6 } },
            { id: 'wall_north', type: 'box', bounds: { minX: -1, minY: 0, minZ: 8, maxX: 3, maxY: 3, maxZ: 9 } },
          ],
        },
        { bounds: { minX: 0.2, minY: 0, minZ: 6.2, maxX: 1.8, maxY: 2, maxZ: 7.8 } },
      );
      const result = validateStoryPackageData(validManifest(), raw);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(
          result.issues.some((issue) => /触发区从出生点不可达/.test(issue.message)),
        ).toBe(true);
      }
    });

    it('rejects a spawn point occupied by a building', () => {
      const raw = layoutWith(
        {
          buildings: [
            { id: 'blocker', type: 'box', bounds: { minX: -1, minY: 0, minZ: -1, maxX: 1, maxY: 3, maxZ: 1 } },
          ],
          colliders: [],
        },
        {},
      );
      const result = validateStoryPackageData(validManifest(), raw);

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(
          result.issues.some((issue) => /出生点被建筑\/碰撞体占用/.test(issue.message)),
        ).toBe(true);
      }
    });
  });

  describe('uniqueness and ordering', () => {
    it('rejects duplicate location/fragment/node/choice IDs', () => {
      const duplicateLocation = validContent();
      const location = structuredClone(must(duplicateLocation.locations[0]));
      location.sortOrder = 2;
      duplicateLocation.locations.push(location);
      expectIssue(expectInvalid(validManifest(), duplicateLocation), /重复的地点 ID/);

      const duplicateFragment = validContent();
      const fragment = structuredClone(must(duplicateFragment.fragments[0]));
      fragment.sortOrder = 2;
      duplicateFragment.fragments.push(fragment);
      expectIssue(expectInvalid(validManifest(), duplicateFragment), /重复的碎片 ID/);

      const duplicateNode = validContent();
      duplicateNode.storyNodes.push(structuredClone(findNode(duplicateNode, 'node_gain')));
      expectIssue(expectInvalid(validManifest(), duplicateNode), /重复的节点 ID/);

      const duplicateChoice = validContent();
      duplicateChoice.storyChoices.push(
        structuredClone(findChoice(duplicateChoice, 'choice_gain_continue')),
      );
      expectIssue(expectInvalid(validManifest(), duplicateChoice), /重复的选项 ID/);
    });

    it('rejects duplicate trigger zone IDs', () => {
      const content = validContent();
      const zone = must(must(content.sceneLayouts[0]).layout.triggerZones[0]);
      const duplicate = structuredClone(zone);
      duplicate.prompt = '另一个触发区';
      must(content.sceneLayouts[0]).layout.triggerZones.push(duplicate);

      expectIssue(expectInvalid(validManifest(), content), /触发区 ID/);
    });

    it('rejects duplicate layoutVersion for the same location', () => {
      const content = validContent();
      const secondLayout = structuredClone(must(content.sceneLayouts[0]));
      secondLayout.id = 'layout_a_v1_copy';
      const secondZone = must(secondLayout.layout.triggerZones[0]);
      secondZone.id = 'zone_a_copy';
      content.sceneLayouts.push(secondLayout);

      expectIssue(expectInvalid(validManifest(), content), /layoutVersion 重复/);
    });

    it('rejects duplicate sortOrder values', () => {
      const duplicateLocationOrder = validContent();
      const locationB = structuredClone(must(duplicateLocationOrder.locations[0]));
      locationB.id = 'loc_b';
      // 保持唯一布局要求：直接加地点会报缺少布局；这里只断言排序错误存在。
      duplicateLocationOrder.locations.push(locationB);
      expectIssue(
        expectInvalid(validManifest(), duplicateLocationOrder),
        /location\.sortOrder 重复/,
      );

      const duplicateFragmentOrder = validContent();
      const fragmentB = structuredClone(must(duplicateFragmentOrder.fragments[0]));
      fragmentB.id = 'frag_b';
      duplicateFragmentOrder.fragments.push(fragmentB);
      expectIssue(
        expectInvalid(validManifest(), duplicateFragmentOrder),
        /fragment\.sortOrder 重复/,
      );

      const duplicateChoiceOrder = validContent();
      const extraChoice = structuredClone(findChoice(duplicateChoiceOrder, 'choice_gain_continue'));
      extraChoice.id = 'choice_gain_extra';
      extraChoice.sortOrder = 0;
      extraChoice.nextNodeId = null;
      duplicateChoiceOrder.storyChoices.push(extraChoice);
      expectIssue(
        expectInvalid(validManifest(), duplicateChoiceOrder),
        /选项 sortOrder 重复/,
      );
    });

    it('rejects a location without any layout', () => {
      const content = validContent();
      content.locations.push({
        id: 'loc_no_layout',
        name: '没有布局的地点',
        description: null,
        sortOrder: 2,
      });

      expectIssue(
        expectInvalid(validManifest(), content),
        /地点至少需要 1 个场景布局/,
      );
    });
  });

  describe('references and trigger rules', () => {
    it('rejects dangling references', () => {
      const missingNext = validContent();
      findChoice(missingNext, 'choice_entry_skip').nextNodeId = 'node_missing';
      expectIssue(expectInvalid(validManifest(), missingNext), /下一节点不存在/);

      const missingReward = validContent();
      findNode(missingReward, 'node_gain').rewardFragmentId = 'frag_missing';
      expectIssue(expectInvalid(validManifest(), missingReward), /奖励碎片不存在/);

      const missingLocation = validContent();
      findNode(missingLocation, 'node_entry').locationId = 'loc_missing';
      expectIssue(expectInvalid(validManifest(), missingLocation), /节点引用的地点不存在/);

      const missingLayoutLocation = validContent();
      must(missingLayoutLocation.sceneLayouts[0]).locationId = 'loc_missing';
      expectIssue(
        expectInvalid(validManifest(), missingLayoutLocation),
        /布局引用的地点不存在/,
      );

      const missingEntry = validContent();
      must(must(missingEntry.sceneLayouts[0]).layout.triggerZones[0]).entryNodeId =
        'node_missing';
      expectIssue(expectInvalid(validManifest(), missingEntry), /入口节点不存在/);
    });

    it('rejects entry/completed node type mismatches', () => {
      const wrongEntry = validContent();
      must(must(wrongEntry.sceneLayouts[0]).layout.triggerZones[0]).entryNodeId =
        'ending_normal';
      expectIssue(expectInvalid(validManifest(), wrongEntry), /入口节点必须是 story 类型/);

      const wrongCompleted = validContent();
      must(must(wrongCompleted.sceneLayouts[0]).layout.triggerZones[0]).completedNodeId =
        'node_final';
      expectIssue(
        expectInvalid(validManifest(), wrongCompleted),
        /完成节点必须是 completed 类型/,
      );
    });

    it('rejects a choice targeting the completed node', () => {
      const content = validContent();
      findChoice(content, 'choice_entry_skip').nextNodeId = 'node_done';

      expectIssue(expectInvalid(validManifest(), content), /选项不能指向 completed 节点/);
    });

    it('rejects a shared trigger entry node', () => {
      const content = validContent();
      const zones = must(content.sceneLayouts[0]).layout.triggerZones;
      const secondZone = structuredClone(must(zones[0]));
      secondZone.id = 'zone_second';
      zones.push(secondZone);

      expectIssue(expectInvalid(validManifest(), content), /入口节点被多个触发区共用/);
    });

    it('rejects a choice targeting a trigger entry node', () => {
      const content = validContent();
      findChoice(content, 'choice_entry_skip').nextNodeId = 'node_entry';

      expectIssue(
        expectInvalid(validManifest(), content),
        /触发区入口节点不能作为选项目标/,
      );
    });

    it('rejects multiple trigger entries converging on the same story node', () => {
      const content = validContent();
      const layout = must(content.sceneLayouts[0]);
      const secondZone = structuredClone(must(layout.layout.triggerZones[0]));
      secondZone.id = 'zone_b';
      secondZone.entryNodeId = 'node_b_entry';
      layout.layout.triggerZones.push(secondZone);

      content.storyNodes.push({
        id: 'node_b_entry',
        locationId: 'loc_a',
        nodeType: 'story',
        endingType: null,
        speaker: null,
        text: '第二入口剧情',
        rewardFragmentId: null,
      });
      content.storyChoices.push({
        id: 'choice_b_merge',
        nodeId: 'node_b_entry',
        text: '汇入共享节点',
        nextNodeId: 'node_final',
        sortOrder: 0,
        prerequisite: null,
      });

      expectIssue(expectInvalid(validManifest(), content), /多入口汇聚/);
    });
  });

  describe('graph structure and endings', () => {
    it('stops propagation with a diagnostic error when the reachability state limit is exceeded', () => {
      const issues = expectInvalid(validManifest(), validContent(), {
        maxReachabilityStates: 2,
      });

      expectIssue(issues, /剧情可达状态数超过上限 2/);
    });

    it('rejects a cycle in the story graph', () => {
      const content = validContent();
      content.storyChoices.push({
        id: 'choice_final_loop',
        nodeId: 'node_final',
        text: '回到之前',
        nextNodeId: 'node_gain',
        sortOrder: 2,
        prerequisite: null,
      });

      expectIssue(expectInvalid(validManifest(), content), /剧情图存在循环/);
    });

    it('rejects unreachable story nodes', () => {
      const content = validContent();
      content.storyNodes.push({
        id: 'node_lonely',
        locationId: 'loc_a',
        nodeType: 'story',
        endingType: null,
        speaker: null,
        text: '无人到达的节点',
        rewardFragmentId: null,
      });
      content.storyChoices.push({
        id: 'choice_lonely',
        nodeId: 'node_lonely',
        text: '结束',
        nextNodeId: null,
        sortOrder: 0,
        prerequisite: null,
      });

      expectIssue(expectInvalid(validManifest(), content), /不可从任何触发区入口到达/);
    });

    it('rejects story nodes without choices and non-story nodes with choices', () => {
      const storyWithoutChoices = validContent();
      storyWithoutChoices.storyChoices = storyWithoutChoices.storyChoices.filter(
        (choice) => choice.nodeId !== 'node_gain',
      );
      expectIssue(
        expectInvalid(validManifest(), storyWithoutChoices),
        /story 节点至少需要 1 个选项/,
      );

      const endingWithChoice = validContent();
      endingWithChoice.storyChoices.push({
        id: 'choice_ending_bad',
        nodeId: 'ending_normal',
        text: '结局后再选',
        nextNodeId: null,
        sortOrder: 0,
        prerequisite: null,
      });
      expectIssue(expectInvalid(validManifest(), endingWithChoice), /ending 节点不能有选项/);
    });

    it('rejects missing normal/true ending nodes', () => {
      const missingNormal = validContent();
      missingNormal.storyNodes = missingNormal.storyNodes.filter(
        (node) => node.id !== 'ending_normal',
      );
      missingNormal.storyChoices = missingNormal.storyChoices.filter(
        (choice) => choice.nextNodeId !== 'ending_normal',
      );
      expectIssue(expectInvalid(validManifest(), missingNormal), /缺少普通结局节点/);

      const missingTrue = validContent();
      missingTrue.storyNodes = missingTrue.storyNodes.filter(
        (node) => node.id !== 'ending_true',
      );
      missingTrue.storyChoices = missingTrue.storyChoices.filter(
        (choice) => choice.nextNodeId !== 'ending_true',
      );
      expectIssue(expectInvalid(validManifest(), missingTrue), /缺少真结局节点/);
    });

    it('rejects unobtainable fragments', () => {
      const content = validContent();
      findNode(content, 'node_gain').rewardFragmentId = null;

      expectIssue(expectInvalid(validManifest(), content), /碎片不可获得/);
    });

    it('rejects a true ending when the fragment is obtainable only on a branch that cannot reach the final node', () => {
      const content = validContent();
      // 碎片仍在 node_gain 分支可获得，但该分支结束场景（回漫游），不再通往 node_final。
      findChoice(content, 'choice_gain_continue').nextNodeId = null;

      const issues = expectInvalid(validManifest(), content);
      expectIssue(issues, /没有可用入口选项|没有可用结局选项/);
    });

    it('rejects a true ending whose fragment condition cannot be satisfied', () => {
      const content = validContent();
      findChoice(content, 'choice_final_true').prerequisite = {
        type: 'fragment_count',
        op: 'gte',
        value: 2,
      };

      const issues = expectInvalid(validManifest(), content);
      expectIssue(issues, /没有可用结局选项|没有可用入口选项/);
    });

    it('rejects non-exclusive final ending choices', () => {
      const content = validContent();
      findChoice(content, 'choice_final_normal').prerequisite = null;

      expectIssue(expectInvalid(validManifest(), content), /结局选项不互斥/);
    });

    it('rejects a final node with no available ending choice for some fragment count', () => {
      const content = validContent();
      findChoice(content, 'choice_final_normal').prerequisite = {
        type: 'fragment_count',
        op: 'lt',
        value: 0,
      };

      expectIssue(expectInvalid(validManifest(), content), /没有可用结局选项/);
    });
  });
});
