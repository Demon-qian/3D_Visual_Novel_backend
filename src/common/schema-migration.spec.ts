import { SchemaMigrationRegistry } from './schema-migration';

describe('SchemaMigrationRegistry', () => {
  it('reports whether migration is needed and migrates registered old versions', () => {
    const registry = new SchemaMigrationRegistry<number, number>(2);
    registry.register(1, (value) => value + 1);

    expect(registry.needsMigration(2)).toBe(false);
    expect(registry.needsMigration(1)).toBe(true);
    expect(registry.migrate(1, 5)).toBe(6);
    // 当前版本不会走迁移函数；调用 migrate 必须失败（调用方应先用 needsMigration 判断）
    expect(() => registry.migrate(2, 5)).toThrow(/未注册 schema 迁移：2 -> 2/);
  });

  it('throws for unregistered old versions and unknown future versions', () => {
    const registry = new SchemaMigrationRegistry<number, number>(2);
    registry.register(1, (value) => value + 1);

    expect(() => registry.migrate(0, 1)).toThrow(/未注册 schema 迁移：0 -> 2/);
    expect(() => registry.migrate(3, 1)).toThrow(/未注册 schema 迁移：3 -> 2/);
    expect(registry.hasMigration(1)).toBe(true);
    expect(registry.hasMigration(0)).toBe(false);
    expect(registry.supportedVersions()).toEqual([1]);
  });

  it('rejects duplicate, out-of-range or current-version registrations', () => {
    const registry = new SchemaMigrationRegistry<number, number>(3);
    registry.register(1, (value) => value);

    expect(() => registry.register(1, (value) => value)).toThrow(/已注册/);
    expect(() => registry.register(3, (value) => value)).toThrow(/必须小于/);
    expect(() => registry.register(4, (value) => value)).toThrow(/必须小于/);
    expect(() => registry.register(-1, (value) => value)).toThrow(/无效/);
  });
});
