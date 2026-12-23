import { HttpStatus } from '@nestjs/common';
import type { LocationEntity } from './entities/location.entity';
import type { SceneLayoutEntity } from './entities/scene-layout.entity';
import { SchemaMigrationRegistry } from '../common/schema-migration';
import {
  CURRENT_LAYOUT_SCHEMA_VERSION,
  LAYOUT_SCHEMA_MIGRATIONS,
  type LayoutContent,
} from '../story/content/story-schema';
import { LocationService } from './location.service';
import type { LocationRepository } from './location.repository';

function locationFixture(id: string, sortOrder: number): LocationEntity {
  return {
    id,
    name: `地点 ${id}`,
    description: null,
    sortOrder,
    contentVersion: '2.0.0',
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function layoutFixture(): SceneLayoutEntity {
  return {
    id: 'layout_library_v2',
    locationId: 'loc_library',
    layoutVersion: 2,
    schemaVersion: 1,
    compatibleFromVersion: 1,
    layoutJson: {
      spawn: { x: 0, y: 0, z: 0, yaw: 0 },
      geometry: { buildings: [], colliders: [] },
      triggerZones: [
        {
          id: 'zone_library_notice',
          bounds: { minX: -2, minY: 0, minZ: 6, maxX: 2, maxY: 2, maxZ: 10 },
          prompt: '查看公告栏',
          entryNodeId: 'node_library_01',
          completedNodeId: 'node_library_done',
        },
      ],
    },
    contentVersion: '2.0.0',
    createdAt: new Date(),
    updatedAt: new Date(),
  } as unknown as SceneLayoutEntity;
}

function serviceWith(
  overrides: Partial<Record<keyof LocationRepository, unknown>> = {},
): LocationService {
  const repository = {
    list: jest.fn().mockResolvedValue([]),
    findById: jest.fn().mockResolvedValue(null),
    findCurrentLayout: jest.fn().mockResolvedValue(null),
    ...overrides,
  } as unknown as LocationRepository;
  return new LocationService(repository);
}

describe('LocationService.listLocations', () => {
  it('returns all locations mapped to views in repository order', async () => {
    const list = jest.fn().mockResolvedValue([
      locationFixture('loc_library', 1),
      locationFixture('loc_old_building', 2),
      locationFixture('loc_rooftop', 3),
    ]);
    const service = serviceWith({ list });

    await expect(service.listLocations()).resolves.toEqual([
      { id: 'loc_library', name: '地点 loc_library', description: null },
      {
        id: 'loc_old_building',
        name: '地点 loc_old_building',
        description: null,
      },
      { id: 'loc_rooftop', name: '地点 loc_rooftop', description: null },
    ]);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it('returns an empty list when there are no locations', async () => {
    const service = serviceWith({ list: jest.fn().mockResolvedValue([]) });

    await expect(service.listLocations()).resolves.toEqual([]);
  });
});

describe('LocationService.assertSnapshotLayoutCompatible schema migrations', () => {
  const currentLayout = (): SceneLayoutEntity =>
    ({
      id: 'layout_library_v3',
      locationId: 'loc_library',
      layoutVersion: 3,
      schemaVersion: 1,
      compatibleFromVersion: 1,
      layoutJson: {},
      contentVersion: '2.2.0',
      createdAt: new Date(),
      updatedAt: new Date(),
    }) as unknown as SceneLayoutEntity;

  const legacySnapshotLayout: SceneLayoutEntity = {
    ...currentLayout(),
    id: 'layout_library_v0',
    layoutVersion: 1,
    schemaVersion: 0,
  };

  it('ships an empty default layout migration registry (strict rejection closure)', () => {
    expect(CURRENT_LAYOUT_SCHEMA_VERSION).toBe(1);
    expect(LAYOUT_SCHEMA_MIGRATIONS.supportedVersions()).toEqual([]);
  });

  it('rejects a snapshot layout with another schemaVersion when no migration is registered', async () => {
    const findCurrentLayout = jest.fn().mockResolvedValue(currentLayout());
    const findLayoutByVersion = jest
      .fn()
      .mockResolvedValue(legacySnapshotLayout);
    const service = new LocationService({
      findCurrentLayout,
      findLayoutByVersion,
    } as unknown as LocationRepository);

    await expect(
      service.assertSnapshotLayoutCompatible('loc_library', 1),
    ).rejects.toMatchObject({
      status: 409,
      code: 'LAYOUT_SCHEMA_UNSUPPORTED',
    });
  });

  it('accepts a migrated legacy layout when a migration validates against the current schema', async () => {
    const migrated: LayoutContent = {
      spawn: { x: 0, y: 0, z: 0, yaw: 0 },
      geometry: { buildings: [], colliders: [] },
      triggerZones: [
        {
          id: 'zone_library_notice',
          bounds: { minX: -2, minY: 0, minZ: 6, maxX: 2, maxY: 2, maxZ: 10 },
          prompt: '查看公告栏',
          entryNodeId: 'node_library_01',
          completedNodeId: 'node_library_done',
        },
      ],
      portals: [],
    };
    const migrations = new SchemaMigrationRegistry<unknown, LayoutContent>(1)
      .register(0, () => migrated);
    const findCurrentLayout = jest.fn().mockResolvedValue(currentLayout());
    const findLayoutByVersion = jest
      .fn()
      .mockResolvedValue(legacySnapshotLayout);
    const service = new LocationService(
      {
        findCurrentLayout,
        findLayoutByVersion,
      } as unknown as LocationRepository,
      migrations,
    );

    await expect(
      service.assertSnapshotLayoutCompatible('loc_library', 1),
    ).resolves.toBeUndefined();
  });

  it('rejects a layout migration returning undefined or throwing', async () => {
    for (const migrate of [
      () => undefined as unknown as LayoutContent,
      () => {
        throw new Error('boom');
      },
    ]) {
      const migrations = new SchemaMigrationRegistry<unknown, LayoutContent>(1)
        .register(0, migrate);
      const service = new LocationService(
        {
          findCurrentLayout: jest.fn().mockResolvedValue(currentLayout()),
          findLayoutByVersion: jest.fn().mockResolvedValue(legacySnapshotLayout),
        } as unknown as LocationRepository,
        migrations,
      );

      await expect(
        service.assertSnapshotLayoutCompatible('loc_library', 1),
      ).rejects.toMatchObject({
        status: 409,
        code: 'LAYOUT_SCHEMA_UNSUPPORTED',
      });
    }
  });

  it('rejects a migrated legacy layout that does not pass the current schema', async () => {
    const migrations = new SchemaMigrationRegistry<unknown, LayoutContent>(1)
      .register(0, () => ({ spawn: {} }) as unknown as LayoutContent);
    const service = new LocationService(
      {
        findCurrentLayout: jest.fn().mockResolvedValue(currentLayout()),
        findLayoutByVersion: jest.fn().mockResolvedValue(legacySnapshotLayout),
      } as unknown as LocationRepository,
      migrations,
    );

    await expect(
      service.assertSnapshotLayoutCompatible('loc_library', 1),
    ).rejects.toMatchObject({
      status: 409,
      code: 'LAYOUT_SCHEMA_UNSUPPORTED',
    });
  });
});

describe('LocationService.getLocationWithCurrentLayout', () => {
  it('composes the location with the zod-validated current layout', async () => {
    const findById = jest.fn().mockResolvedValue(locationFixture('loc_library', 1));
    const findCurrentLayout = jest.fn().mockResolvedValue(layoutFixture());
    const service = serviceWith({ findById, findCurrentLayout });

    const result = await service.getLocationWithCurrentLayout('loc_library');

    expect(result).toMatchObject({
      location: {
        id: 'loc_library',
        name: '地点 loc_library',
        description: null,
      },
      layout: {
        id: 'layout_library_v2',
        locationId: 'loc_library',
        layoutVersion: 2,
        schemaVersion: 1,
        compatibleFromVersion: 1,
        spawn: { x: 0, y: 0, z: 0, yaw: 0 },
        triggerZones: [
          {
            id: 'zone_library_notice',
            prompt: '查看公告栏',
            entryNodeId: 'node_library_01',
            completedNodeId: 'node_library_done',
          },
        ],
      },
    });
  });

  it('returns null when the location does not exist', async () => {
    const service = serviceWith({ findById: jest.fn().mockResolvedValue(null) });

    await expect(
      service.getLocationWithCurrentLayout('loc_missing'),
    ).resolves.toBeNull();
  });

  it('rejects layouts whose JSON does not match the schema version', async () => {
    const findById = jest.fn().mockResolvedValue(locationFixture('loc_library', 1));
    const findCurrentLayout = jest.fn().mockResolvedValue({
      ...layoutFixture(),
      layoutJson: { spawn: {} },
    });
    const service = serviceWith({ findById, findCurrentLayout });

    await expect(
      service.getLocationWithCurrentLayout('loc_library'),
    ).rejects.toMatchObject({
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'DATA_INTEGRITY_ERROR',
    });
  });
});

describe('LocationService.getCurrentLayoutView', () => {
  it('returns null when the location does not exist', async () => {
    const service = serviceWith({
      findById: jest.fn().mockResolvedValue(null),
    });
    await expect(service.getCurrentLayoutView('loc_missing')).resolves.toBeNull();
  });

  it('throws DATA_INTEGRITY_ERROR when the location has no layout', async () => {
    const service = serviceWith({
      findById: jest.fn().mockResolvedValue(locationFixture('loc_library', 1)),
      findCurrentLayout: jest.fn().mockResolvedValue(null),
    });
    await expect(
      service.getCurrentLayoutView('loc_library'),
    ).rejects.toMatchObject({
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: 'DATA_INTEGRITY_ERROR',
    });
  });

  it('returns the current layout view including portals', async () => {
    const layout = layoutFixture();
    layout.layoutJson = {
      ...layout.layoutJson,
      portals: [
        {
          id: 'portal_library_exit',
          bounds: { minX: -2, minY: 0, minZ: -2.4, maxX: 2, maxY: 2.2, maxZ: -1 },
          prompt: '离开图书馆',
          targetLocationId: 'loc_campus',
        },
      ],
    };
    const service = serviceWith({
      findById: jest.fn().mockResolvedValue(locationFixture('loc_library', 1)),
      findCurrentLayout: jest.fn().mockResolvedValue(layout),
    });
    const view = await service.getCurrentLayoutView('loc_library');
    expect(view).toMatchObject({
      id: 'layout_library_v2',
      locationId: 'loc_library',
      portals: [
        {
          id: 'portal_library_exit',
          prompt: '离开图书馆',
          targetLocationId: 'loc_campus',
        },
      ],
    });
  });
});
