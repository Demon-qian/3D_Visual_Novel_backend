import type { LocationEntity } from '../../location/entities/location.entity';
import type { FragmentEntity } from '../../story/entities/fragment.entity';
import type { StoryChoiceEntity } from '../../story/entities/story-choice.entity';
import type {
  SceneLayoutContent,
  StoryContent,
} from '../../story/content/story-schema';
import {
  findHistoryUniqueKeyConflicts,
  findLayoutVersionConflicts,
  type StoredLayoutRow,
} from './content-compatibility-guard';

function incomingLayout(): SceneLayoutContent {
  return {
    id: 'layout_library_v1',
    locationId: 'loc_library',
    layoutVersion: 1,
    schemaVersion: 1,
    compatibleFromVersion: 1,
    layout: {
      spawn: { x: 0, y: 0, z: 0, yaw: 0 },
      geometry: { buildings: [], colliders: [] },
      triggerZones: [
        {
          id: 'zone_library_notice',
          bounds: { minX: -1, minY: 0, minZ: -1, maxX: 1, maxY: 2, maxZ: 1 },
          prompt: '查看公告栏',
          entryNodeId: 'node_library_01',
          completedNodeId: 'node_library_done',
        },
      ],
      portals: [],
    },
  };
}

function storedLayout(overrides: Partial<StoredLayoutRow> = {}): StoredLayoutRow {
  const source = incomingLayout();
  return {
    id: source.id,
    locationId: source.locationId,
    layoutVersion: source.layoutVersion,
    schemaVersion: source.schemaVersion,
    compatibleFromVersion: source.compatibleFromVersion,
    layoutJson: source.layout,
    ...overrides,
  };
}

describe('layout version drift guard', () => {
  it('accepts an identical layout', () => {
    expect(findLayoutVersionConflicts([storedLayout()], [incomingLayout()])).toEqual(
      [],
    );
  });

  it('treats equal JSON with reordered keys as identical', () => {
    const source = incomingLayout();
    const stored = storedLayout({
      layoutJson: {
        triggerZones: source.layout.triggerZones,
        geometry: source.layout.geometry,
        spawn: { yaw: 0, z: 0, y: 0, x: 0 },
        portals: source.layout.portals,
      },
    });

    expect(findLayoutVersionConflicts([stored], [source])).toEqual([]);
  });

  it('treats a stored layout without portals as identical to incoming portals: []', () => {
    const source = incomingLayout();
    const { portals: _portals, ...withoutPortals } = source.layout;
    const stored = storedLayout({
      layoutJson: {
        spawn: withoutPortals.spawn,
        geometry: withoutPortals.geometry,
        triggerZones: withoutPortals.triggerZones,
      },
    });

    expect(findLayoutVersionConflicts([stored], [source])).toEqual([]);
  });

  it('reports layout content changes made without bumping layoutVersion', () => {
    const source = incomingLayout();
    const stored = storedLayout({
      layoutJson: {
        ...source.layout,
        spawn: { x: 3, y: 0, z: 0, yaw: 0 },
      },
    });

    const issues = findLayoutVersionConflicts([stored], [source]);

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/layout_library_v1/);
    expect(issues[0]).toMatch(/layoutVersion/);
  });

  it('reports schema or compatibility metadata changes made without bumping layoutVersion', () => {
    expect(
      findLayoutVersionConflicts(
        [storedLayout({ schemaVersion: 2 })],
        [incomingLayout()],
      ),
    ).toHaveLength(1);
    expect(
      findLayoutVersionConflicts(
        [storedLayout({ compatibleFromVersion: 2 })],
        [incomingLayout()],
      ),
    ).toHaveLength(1);
  });

  it('accepts changed content once layoutVersion is bumped or the layout id is new', () => {
    const source = incomingLayout();
    const bumped = storedLayout({ layoutVersion: 2 });
    const otherId = storedLayout({ id: 'layout_library_v1_old', layoutVersion: 1 });

    expect(findLayoutVersionConflicts([bumped], [source])).toEqual([]);
    expect(findLayoutVersionConflicts([otherId], [source])).toEqual([]);
    expect(findLayoutVersionConflicts([], [source])).toEqual([]);
  });
});

function historyContent(): StoryContent {
  return {
    locations: [
      { id: 'loc_a', name: '地点 A', description: null, sortOrder: 1 },
      { id: 'loc_b', name: '地点 B', description: null, sortOrder: 2 },
    ],
    fragments: [{ id: 'frag_a', name: '碎片 A', description: null, sortOrder: 1 }],
    sceneLayouts: [],
    storyNodes: [
      {
        id: 'node_a',
        locationId: 'loc_a',
        nodeType: 'story',
        endingType: null,
        speaker: null,
        text: '入口',
        rewardFragmentId: null,
      },
    ],
    storyChoices: [
      {
        id: 'choice_a',
        nodeId: 'node_a',
        text: '选择 A',
        nextNodeId: null,
        sortOrder: 0,
        prerequisite: null,
      },
    ],
  };
}

function historyLocationRow(id: string, sortOrder: number): LocationEntity {
  return { id, sortOrder } as LocationEntity;
}

function historyFragmentRow(id: string, sortOrder: number): FragmentEntity {
  return { id, sortOrder } as FragmentEntity;
}

function historyChoiceRow(
  id: string,
  nodeId: string,
  sortOrder: number,
): StoryChoiceEntity {
  return { id, nodeId, sortOrder } as StoryChoiceEntity;
}

describe('history unique key conflicts', () => {
  const content = historyContent();

  it('rejects historical locations occupying incoming sort orders', () => {
    const issues = findHistoryUniqueKeyConflicts(
      [historyLocationRow('loc_legacy', 2)],
      [],
      [],
      content,
    );

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/loc_legacy/);
  });

  it('accepts historical locations outside the incoming sort orders', () => {
    expect(
      findHistoryUniqueKeyConflicts(
        [historyLocationRow('loc_legacy', 20)],
        [],
        [],
        content,
      ),
    ).toEqual([]);
  });

  it('rejects historical fragments occupying incoming sort orders', () => {
    const issues = findHistoryUniqueKeyConflicts(
      [],
      [historyFragmentRow('frag_legacy', 1)],
      [],
      content,
    );

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/frag_legacy/);
  });

  it('rejects historical choices occupying incoming node and sort pairs', () => {
    const issues = findHistoryUniqueKeyConflicts(
      [],
      [],
      [historyChoiceRow('choice_legacy', 'node_a', 0)],
      content,
    );

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatch(/choice_legacy/);
  });

  it('ignores historical rows whose keys do not overlap the package', () => {
    expect(
      findHistoryUniqueKeyConflicts(
        [historyLocationRow('loc_a', 5)],
        [historyFragmentRow('frag_a', 9)],
        [historyChoiceRow('choice_a', 'node_a', 3)],
        content,
      ),
    ).toEqual([]);
  });
});
