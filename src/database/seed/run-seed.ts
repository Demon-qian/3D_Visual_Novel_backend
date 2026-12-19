import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import type { Env } from '../../config/env';
import { validateStoryDirectory } from '../../story/content/story-package';
import type { StoryValidationIssue } from '../../story/content/story-validator';
import { buildDataSourceOptions } from '../typeorm.config';
import { assertSeedCompatibleWithStoredReferences } from './content-compatibility-guard';
import { seedContent, type ContentSeedSummary } from './seed-content';
import {
  seedDemoUser,
  type DemoUserSeedResult,
} from './seed-demo-user';

export class StorySeedValidationError extends Error {
  constructor(readonly issues: StoryValidationIssue[]) {
    super(`剧情内容校验失败（${issues.length} 项），已取消 seed`);
    this.name = 'StorySeedValidationError';
  }
}

export interface SeedOptions {
  database?: string;
  contentDirectory?: string;
  seedDemoAccount?: boolean;
}

export interface SeedSummary {
  database: string;
  content: ContentSeedSummary;
  demoUser: DemoUserSeedResult | null;
}

function resolveDemoPassword(
  env: Env,
  seedDemoAccountOverride?: boolean,
): string | null {
  const isProduction = env.NODE_ENV === 'production';
  const requested =
    seedDemoAccountOverride ??
    (isProduction
      ? env.SEED_DEMO_ACCOUNT === 'true'
      : env.SEED_DEMO_ACCOUNT !== 'false');

  if (!requested) {
    return null;
  }
  if (isProduction) {
    throw new Error(
      '生产环境禁止 seed 演示账号：请设置 SEED_DEMO_ACCOUNT=false 或不传 seedDemoAccount',
    );
  }
  if (!env.SEED_DEMO_PASSWORD) {
    throw new Error(
      '已启用演示账号 seed，但缺少 SEED_DEMO_PASSWORD（参考 .env.example）',
    );
  }
  return env.SEED_DEMO_PASSWORD;
}

/**
 * 校验 content/story，并在单个 MySQL 事务内写内容、校验历史引用兼容性、写入演示账号。
 * 任何校验或写入失败都会整体回滚。
 */
export async function seedDatabase(
  env: Env,
  options: SeedOptions = {},
): Promise<SeedSummary> {
  const database = options.database ?? env.DB_DATABASE;
  const contentDirectory = resolve(
    process.cwd(),
    options.contentDirectory ?? 'content/story',
  );

  const validation = await validateStoryDirectory(contentDirectory);
  if (!validation.ok) {
    throw new StorySeedValidationError(validation.issues);
  }

  const demoPassword = resolveDemoPassword(env, options.seedDemoAccount);

  const dataSource = new DataSource(buildDataSourceOptions(env, database));
  await dataSource.initialize();
  try {
    return await dataSource.transaction(async (manager) => {
      await assertSeedCompatibleWithStoredReferences(
        manager,
        validation.content,
        validation.manifest,
      );
      const content = await seedContent(
        manager,
        validation.content,
        validation.manifest,
      );
      const demoUser =
        demoPassword === null
          ? null
          : await seedDemoUser(manager, demoPassword, env.PASSWORD_HASH_ROUNDS);
      return { database, content, demoUser };
    });
  } finally {
    await dataSource.destroy();
  }
}
