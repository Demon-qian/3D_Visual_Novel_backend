import { DataSource } from 'typeorm';
import type { Env } from '../../config/env';
import { buildDataSourceOptions } from '../typeorm.config';

export const BUSINESS_TABLES = [
  'save_snapshot',
  'playthrough_choice_log',
  'playthrough_fragment',
  'playthrough',
  'scene_layout',
  'story_choice',
  'story_node',
  'fragment',
  'location',
  'user',
] as const;

/**
 * 集成测试专用库护栏：必须在任何连接或 TRUNCATE 之前调用。
 */
export function assertSafeTestDatabase(env: Env): void {
  if (env.NODE_ENV === 'production') {
    throw new Error('生产环境禁止运行测试库集成测试或清表（NODE_ENV=production）');
  }
  if (env.DB_TEST_DATABASE === env.DB_DATABASE) {
    throw new Error(
      `DB_TEST_DATABASE 不能与 DB_DATABASE 相同：${env.DB_TEST_DATABASE}（拒绝连接/清表）`,
    );
  }
  if (
    !env.DB_TEST_DATABASE.endsWith('_test') &&
    env.ALLOW_TEST_DB_TRUNCATE !== 'true'
  ) {
    throw new Error(
      `DB_TEST_DATABASE 必须以 _test 结尾，或显式设置 ALLOW_TEST_DB_TRUNCATE=true（当前：${env.DB_TEST_DATABASE}）`,
    );
  }
}

export async function createTestDataSource(env: Env): Promise<DataSource> {
  assertSafeTestDatabase(env);
  const dataSource = new DataSource(
    buildDataSourceOptions(env, env.DB_TEST_DATABASE),
  );
  await dataSource.initialize();
  await dataSource.runMigrations();
  return dataSource;
}

export async function resetBusinessTables(
  dataSource: DataSource,
  env: Env,
): Promise<void> {
  assertSafeTestDatabase(env);
  const dataSourceDatabase =
    dataSource.options.type === 'mysql' ? dataSource.options.database : undefined;
  if (dataSourceDatabase !== env.DB_TEST_DATABASE) {
    throw new Error(
      `数据源连接的库（${String(dataSourceDatabase)}）与 DB_TEST_DATABASE（${env.DB_TEST_DATABASE}）不一致，拒绝清表`,
    );
  }

  const runner = dataSource.createQueryRunner();
  await runner.connect();
  try {
    await runner.query('SET FOREIGN_KEY_CHECKS = 0');
    try {
      for (const table of BUSINESS_TABLES) {
        await runner.query(`TRUNCATE TABLE \`${table}\``);
      }
    } finally {
      await runner.query('SET FOREIGN_KEY_CHECKS = 1');
    }
  } finally {
    await runner.release();
  }
}
