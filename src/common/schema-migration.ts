/**
 * 显式 schema 迁移表：旧版本数据只有在注册了从旧版本到当前版本的显式迁移函数
 * （且迁移结果通过当前版本校验）时才允许读取/返回；未注册则明确拒绝，
 * 不允许按新结构原样读取旧数据，也不允许静默重置。
 */
export class SchemaMigrationRegistry<Old, New> {
  private readonly migrations = new Map<number, (old: Old) => New>();

  constructor(readonly currentVersion: number) {}

  register(fromVersion: number, migrate: (old: Old) => New): this {
    if (!Number.isInteger(fromVersion) || fromVersion < 0) {
      throw new Error(`无效的迁移来源版本：${fromVersion}`);
    }
    if (fromVersion >= this.currentVersion) {
      throw new Error(
        `迁移来源版本 ${fromVersion} 必须小于当前版本 ${this.currentVersion}`,
      );
    }
    if (this.migrations.has(fromVersion)) {
      throw new Error(`迁移来源版本 ${fromVersion} 已注册`);
    }
    this.migrations.set(fromVersion, migrate);
    return this;
  }

  hasMigration(fromVersion: number): boolean {
    return this.migrations.has(fromVersion);
  }

  supportedVersions(): number[] {
    return [...this.migrations.keys()].sort((left, right) => left - right);
  }

  /** 是否需要迁移（与是否已注册迁移分开判断，避免用返回值 null 混淆两种语义）。 */
  needsMigration(fromVersion: number): boolean {
    return fromVersion !== this.currentVersion;
  }

  /**
   * 迁移到当前版本：未注册迁移或迁移函数抛错时抛出异常。
   * 迁移函数返回 null/undefined 是否合法由调用方结合 needsMigration 判断；
   * 对旧版本调用本方法前应先用 needsMigration(fromVersion) 判断。
   */
  migrate(fromVersion: number, data: Old): New {
    const migration = this.migrations.get(fromVersion);
    if (!migration) {
      throw new Error(
        `未注册 schema 迁移：${fromVersion} -> ${this.currentVersion}`,
      );
    }
    return migration(data);
  }
}
