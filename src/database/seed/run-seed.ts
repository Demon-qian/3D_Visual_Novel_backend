import { resolve } from 'node:path';
import { DataSource } from 'typeorm';
import type { Env } from '../../config/env';
import { validateStoryDirectory } from '../../story/content/story-package';
import type { StoryValidationIssue } from '../../story/content/story-validator';
import { buildDataSourceOptions } from '../typeorm.config';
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
}

export interface SeedSummary {
  database: string;
  content: ContentSeedSummary;
  demoUser: DemoUserSeedResult;
}

/**
 * 校验 content/story 后，在单个 MySQL 事务内写入内容与演示账号。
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

  const dataSource = new DataSource(buildDataSourceOptions(env, database));
  await dataSource.initialize();
  try {
    return await dataSource.transaction(async (manager) => {
      const content = await seedContent(
        manager,
        validation.content,
        validation.manifest,
      );
      const demoUser = await seedDemoUser(manager, env.PASSWORD_HASH_ROUNDS);
      return { database, content, demoUser };
    });
  } finally {
    await dataSource.destroy();
  }
}
