import { SchemaMigrationRegistry } from '../common/schema-migration';
import { DomainException } from '../common/domain.exception';
import { SaveService, SNAPSHOT_SCHEMA_MIGRATIONS } from './save.service';
import type { SaveRepository } from './save.repository';
import type { SaveSnapshotEntity } from './entities/save-snapshot.entity';

const manifest = {
  schemaVersion: 1,
  contentVersion: '2.2.0',
  compatibleFromVersion: '1.0.0',
};

function makeSnapshot(
  overrides: Partial<SaveSnapshotEntity> = {},
): SaveSnapshotEntity {
  return {
    id: '1',
    playthroughId: '1',
    version: 3,
    schemaVersion: 1,
    contentVersion: '2.2.0',
    status: 'active',
    locationId: 'loc_library',
    layoutVersion: 3,
    currentNodeId: 'node_library_02',
    endingNodeId: null,
    snapshotJson: {
      status: 'active',
      locationId: 'loc_library',
      layoutVersion: 3,
      currentNodeId: 'node_library_02',
      endingNodeId: null,
      consumedNodeIds: ['node_library_01'],
      fragmentIds: ['frag_library_notice'],
    },
    createdAt: new Date(),
    ...overrides,
  } as SaveSnapshotEntity;
}

function serviceWith(
  migrations: SchemaMigrationRegistry<
    Record<string, unknown>,
    Record<string, unknown>
  > = SNAPSHOT_SCHEMA_MIGRATIONS,
): SaveService {
  const repository = {
    findLatestByPlaythroughId: jest.fn(),
    insert: jest.fn(),
    findDistinctLocationIds: jest.fn(),
  } as unknown as SaveRepository;
  return new SaveService(repository, migrations);
}

describe('SaveService.assertSnapshotCompatible', () => {
  it('ships an empty default snapshot migration registry (strict rejection closure)', () => {
    expect(SNAPSHOT_SCHEMA_MIGRATIONS.currentVersion).toBe(1);
    expect(SNAPSHOT_SCHEMA_MIGRATIONS.supportedVersions()).toEqual([]);
  });

  it('accepts a snapshot whose schema and content versions are current', () => {
    const snapshot = makeSnapshot();

    expect(serviceWith().assertSnapshotCompatible(snapshot, manifest)).toEqual(
      snapshot.snapshotJson,
    );
  });

  it('rejects a legacy schemaVersion when no migration is registered', () => {
    const snapshot = makeSnapshot({ schemaVersion: 0 });

    expect(() => serviceWith().assertSnapshotCompatible(snapshot, manifest)).toThrow(
      DomainException,
    );
    try {
      serviceWith().assertSnapshotCompatible(snapshot, manifest);
    } catch (error) {
      expect((error as DomainException).code).toBe('SAVE_SCHEMA_UNSUPPORTED');
      expect((error as DomainException).getStatus()).toBe(409);
    }
  });

  it('upgrades a legacy snapshot in memory when an explicit migration is registered', () => {
    const legacy = { version: 0, payload: 'legacy' };
    const migrations = new SchemaMigrationRegistry<
      Record<string, unknown>,
      Record<string, unknown>
    >(1).register(0, (old) => {
      expect(old).toBe(legacy);
      return { ...makeSnapshot().snapshotJson };
    });
    const snapshot = makeSnapshot({
      schemaVersion: 0,
      snapshotJson: legacy,
    });

    const migrated = serviceWith(migrations).assertSnapshotCompatible(
      snapshot,
      manifest,
    );

    expect(migrated).toMatchObject({
      status: 'active',
      locationId: 'loc_library',
      fragmentIds: ['frag_library_notice'],
    });
    // 内存迁移后快照按当前结构参与一致性校验，原对象字段被替换
    expect(snapshot.schemaVersion).toBe(1);
    expect(snapshot.snapshotJson).toBe(migrated);
  });

  it('rejects a legacy snapshot when the registered migration throws', () => {
    const migrations = new SchemaMigrationRegistry<
      Record<string, unknown>,
      Record<string, unknown>
    >(1).register(0, () => {
      throw new Error('bad old data');
    });
    const snapshot = makeSnapshot({ schemaVersion: 0 });

    try {
      serviceWith(migrations).assertSnapshotCompatible(snapshot, manifest);
      throw new Error('expected rejection');
    } catch (error) {
      expect((error as DomainException).code).toBe('SAVE_SCHEMA_UNSUPPORTED');
      expect((error as DomainException).getStatus()).toBe(409);
    }
  });

  it.each([
    ['returns undefined', () => undefined],
    ['returns null', () => null],
    ['returns a malformed object', () => ({ status: 'active', locationId: 1 })],
  ])('rejects a migration that %s with 409 SAVE_SCHEMA_UNSUPPORTED', (_name, migrate) => {
    const migrations = new SchemaMigrationRegistry<
      Record<string, unknown>,
      Record<string, unknown>
    >(1).register(0, migrate as unknown as (old: Record<string, unknown>) => Record<string, unknown>);
    const snapshot = makeSnapshot({ schemaVersion: 0 });

    try {
      serviceWith(migrations).assertSnapshotCompatible(snapshot, manifest);
      throw new Error('expected rejection');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainException);
      expect((error as DomainException).code).toBe('SAVE_SCHEMA_UNSUPPORTED');
      expect((error as DomainException).getStatus()).toBe(409);
    }
    // 失败时不能把旧数据标成新 schema
    expect(snapshot.schemaVersion).toBe(0);
  });

  it('rejects a migration that throws and keeps the original schemaVersion', () => {
    const migrations = new SchemaMigrationRegistry<
      Record<string, unknown>,
      Record<string, unknown>
    >(1).register(0, () => {
      throw new Error('boom');
    });
    const snapshot = makeSnapshot({ schemaVersion: 0, snapshotJson: { legacy: true } });

    expect(() =>
      serviceWith(migrations).assertSnapshotCompatible(snapshot, manifest),
    ).toThrow(/迁移失败/);
    expect(snapshot.schemaVersion).toBe(0);
    expect(snapshot.snapshotJson).toEqual({ legacy: true });
  });

  it('rejects content outside the manifest compatibility range and future schema', () => {
    expect(() =>
      serviceWith().assertSnapshotCompatible(
        makeSnapshot({ contentVersion: '0.9.0' }),
        manifest,
      ),
    ).toThrow(/存档内容版本/);
    expect(() =>
      serviceWith().assertSnapshotCompatible(
        makeSnapshot({ schemaVersion: 2 }),
        manifest,
      ),
    ).toThrow(/schemaVersion 2 不受支持/);
  });
});
