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

export async function createTestDataSource(env: Env): Promise<DataSource> {
  const dataSource = new DataSource(
    buildDataSourceOptions(env, env.DB_TEST_DATABASE),
  );
  await dataSource.initialize();
  await dataSource.runMigrations();
  return dataSource;
}

export async function resetBusinessTables(
  dataSource: DataSource,
): Promise<void> {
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
