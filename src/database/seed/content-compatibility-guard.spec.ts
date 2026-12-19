import type { SceneLayoutContent } from '../../story/content/story-schema';
import {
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
