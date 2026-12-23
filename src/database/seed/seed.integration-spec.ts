import bcrypt from 'bcryptjs';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { DataSource } from 'typeorm';
import { loadEnv } from '../../config/load-env';
import type { Env } from '../../config/env';
import { UserEntity } from '../../auth/entities/user.entity';
import { LocationEntity } from '../../location/entities/location.entity';
import { SceneLayoutEntity } from '../../location/entities/scene-layout.entity';
import { FragmentEntity } from '../../story/entities/fragment.entity';
import { StoryChoiceEntity } from '../../story/entities/story-choice.entity';
import { StoryNodeEntity } from '../../story/entities/story-node.entity';
import { validateStoryDirectory } from '../../story/content/story-package';
import { createTestDataSource, resetBusinessTables } from '../testing/test-database';
import { seedContent } from './seed-content';
import { DEMO_ACCOUNT, seedDemoUser } from './seed-demo-user';
import { seedDatabase, StorySeedValidationError } from './run-seed';

const LEGACY_HASH64 = 'b'.repeat(64);

function must<T>(value: T | undefined): T {
  if (value === undefined) {
    throw new Error('测试 fixture 缺少预期数据');
  }
  return value;
}

async function loadValidatedRepositoryContent() {
  const validation = await validateStoryDirectory(
    resolve(process.cwd(), 'content/story'),
  );
  if (!validation.ok) {
    throw new Error('仓库内 content/story 应通过校验');
  }
  return validation;
}

describe('content and demo user seed (real MySQL)', () => {
  let env: Env;
  let dataSource: DataSource;
  let demoPassword: string;

  async function insertLegacyContentAndUser(): Promise<void> {
    await dataSource.query(
      `INSERT INTO \`user\` (\`id\`, \`username\`, \`password_hash\`, \`display_name\`) VALUES (100, 'legacy_user', '$2b$12$legacyhash', NULL)`,
    );
    await dataSource.query(
      `INSERT INTO \`location\` (\`id\`, \`name\`, \`description\`, \`sort_order\`, \`content_version\`) VALUES ('loc_legacy', '旧地点', NULL, 2, '0.9.0')`,
    );
    await dataSource.query(
      `INSERT INTO \`scene_layout\` (\`id\`, \`location_id\`, \`layout_version\`, \`schema_version\`, \`compatible_from_version\`, \`layout_json\`, \`content_version\`) VALUES ('layout_legacy', 'loc_legacy', 1, 1, 1, '{}', '0.9.0')`,
    );
    await dataSource.query(
      `INSERT INTO \`story_node\` (\`id\`, \`location_id\`, \`node_type\`, \`ending_type\`, \`speaker\`, \`text\`, \`reward_fragment_id\`, \`content_version\`) VALUES ('node_legacy', 'loc_legacy', 'story', NULL, NULL, '旧节点', NULL, '0.9.0')`,
    );
    await dataSource.query(
      `INSERT INTO \`playthrough\` (\`id\`, \`user_id\`, \`status\`, \`current_location_id\`, \`current_node_id\`, \`ending_node_id\`, \`version\`, \`ended_at\`) VALUES (100, 100, 'active', 'loc_legacy', 'node_legacy', NULL, 1, NULL)`,
    );
  }

  beforeAll(async () => {
    env = loadEnv();
    const configuredDemoPassword = env.SEED_DEMO_PASSWORD;
    if (!configuredDemoPassword) {
      throw new Error('集成测试需要配置 SEED_DEMO_PASSWORD（见 .env.example）');
    }
    demoPassword = configuredDemoPassword;
    dataSource = await createTestDataSource(env);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await resetBusinessTables(dataSource, env);
      await dataSource.destroy();
    }
  });

  beforeEach(async () => {
    await resetBusinessTables(dataSource, env);
  });

  it('seeds content and demo user idempotently with bcrypt hash', async () => {
    const validation = await loadValidatedRepositoryContent();
    const expectedContent = validation.content;

    const first = await seedDatabase(env, {
      database: env.DB_TEST_DATABASE,
      seedDemoAccount: true,
    });
    expect(first.content).toEqual({
      contentVersion: '2.3.0',
      locations: 4,
      fragments: 5,
      sceneLayouts: 4,
      storyNodes: 32,
      storyChoices: 30,
    });
    expect(first.demoUser).toEqual({
      username: DEMO_ACCOUNT.username,
      created: true,
    });

    const locationRepository = dataSource.getRepository(LocationEntity);
    const location = await locationRepository.findOneByOrFail({
      id: 'loc_library',
    });
    expect(location).toMatchObject({
      name: '图书馆',
      sortOrder: 1,
      contentVersion: '2.3.0',
    });

    const layout = await dataSource
      .getRepository(SceneLayoutEntity)
      .findOneByOrFail({ id: 'layout_campus_v1' });
    expect(layout.contentVersion).toBe('2.3.0');
    expect(layout.layoutJson).toEqual(
      must(expectedContent.sceneLayouts[0]).layout,
    );
    const libraryLayout = await dataSource
      .getRepository(SceneLayoutEntity)
      .findOneByOrFail({ id: 'layout_library_v4' });
    expect(libraryLayout.contentVersion).toBe('2.3.0');
    expect(libraryLayout.layoutVersion).toBe(4);

    const choice = await dataSource
      .getRepository(StoryChoiceEntity)
      .findOneByOrFail({ id: 'choice_library_final_true' });
    expect(choice.prerequisiteJson).toEqual({
      type: 'fragment_count',
      op: 'gte',
      value: 4,
    });

    expect(await locationRepository.count()).toBe(4);
    expect(await dataSource.getRepository(FragmentEntity).count()).toBe(5);
    expect(await dataSource.getRepository(SceneLayoutEntity).count()).toBe(4);
    expect(await dataSource.getRepository(StoryNodeEntity).count()).toBe(32);
    expect(await dataSource.getRepository(StoryChoiceEntity).count()).toBe(30);

    const userRepository = dataSource.getRepository(UserEntity);
    expect(await userRepository.count()).toBe(1);
    const user = await userRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.username = :username', { username: DEMO_ACCOUNT.username })
      .getOneOrFail();
    expect(user.displayName).toBe(DEMO_ACCOUNT.displayName);
    expect(user.passwordHash.startsWith('$2b$')).toBe(true);
    expect(user.passwordHash).not.toContain(demoPassword);
    expect(bcrypt.getRounds(user.passwordHash)).toBe(env.PASSWORD_HASH_ROUNDS);
    await expect(
      bcrypt.compare(demoPassword, user.passwordHash),
    ).resolves.toBe(true);
    await expect(
      bcrypt.compare('wrong-password', user.passwordHash),
    ).resolves.toBe(false);

    const second = await seedDatabase(env, {
      database: env.DB_TEST_DATABASE,
      seedDemoAccount: true,
    });
    expect(second.demoUser).toEqual({
      username: DEMO_ACCOUNT.username,
      created: false,
    });
    expect(await userRepository.count()).toBe(1);
    expect(await locationRepository.count()).toBe(4);
    expect(await dataSource.getRepository(StoryNodeEntity).count()).toBe(32);
  });

  it('skips demo account when disabled and refuses it in production', async () => {
    const skipped = await seedDatabase(env, {
      database: env.DB_TEST_DATABASE,
      seedDemoAccount: false,
    });
    expect(skipped.demoUser).toBeNull();
    expect(await dataSource.getRepository(UserEntity).count()).toBe(0);
    expect(await dataSource.getRepository(LocationEntity).count()).toBe(4);

    await resetBusinessTables(dataSource, env);
    const productionEnv: Env = {
      ...env,
      NODE_ENV: 'production',
      SEED_DEMO_ACCOUNT: 'false',
    };
    const productionSummary = await seedDatabase(productionEnv, {
      database: env.DB_TEST_DATABASE,
    });
    expect(productionSummary.demoUser).toBeNull();
    expect(await dataSource.getRepository(UserEntity).count()).toBe(0);
    expect(await dataSource.getRepository(LocationEntity).count()).toBe(4);

    await expect(
      seedDatabase(productionEnv, {
        database: env.DB_TEST_DATABASE,
        seedDemoAccount: true,
      }),
    ).rejects.toThrow(/生产环境禁止 seed 演示账号/);
    expect(await dataSource.getRepository(UserEntity).count()).toBe(0);
  });

  it('updates rows in the current package and preserves historical rows untouched', async () => {
    const locationRepository = dataSource.getRepository(LocationEntity);
    const layoutRepository = dataSource.getRepository(SceneLayoutEntity);

    await locationRepository.insert([
      {
        id: 'loc_library',
        name: '旧图书馆',
        description: null,
        sortOrder: 1,
        contentVersion: '0.9.0',
      },
      {
        id: 'loc_legacy',
        name: '历史地点',
        description: null,
        sortOrder: 20,
        contentVersion: '0.9.0',
      },
    ]);
    await layoutRepository.insert({
      id: 'layout_legacy',
      locationId: 'loc_legacy',
      layoutVersion: 1,
      schemaVersion: 1,
      compatibleFromVersion: 1,
      layoutJson: {},
      contentVersion: '0.9.0',
    });

    await seedDatabase(env, {
      database: env.DB_TEST_DATABASE,
      seedDemoAccount: false,
    });

    const currentLocation = await locationRepository.findOneByOrFail({
      id: 'loc_library',
    });
    expect(currentLocation.name).toBe('图书馆');
    expect(currentLocation.contentVersion).toBe('2.3.0');

    const legacyLocation = await locationRepository.findOneByOrFail({
      id: 'loc_legacy',
    });
    expect(legacyLocation.name).toBe('历史地点');
    expect(legacyLocation.contentVersion).toBe('0.9.0');

    const legacyLayout = await layoutRepository.findOneByOrFail({
      id: 'layout_legacy',
    });
    expect(legacyLayout.contentVersion).toBe('0.9.0');
  });

  it('rolls back all seed writes when a transaction fails', async () => {
    const validation = await loadValidatedRepositoryContent();

    await expect(
      dataSource.transaction(async (manager) => {
        await seedContent(manager, validation.content, validation.manifest);
        await seedDemoUser(manager, demoPassword, env.PASSWORD_HASH_ROUNDS);
        throw new Error('forced rollback');
      }),
    ).rejects.toThrow(/forced rollback/);

    expect(await dataSource.getRepository(LocationEntity).count()).toBe(0);
    expect(await dataSource.getRepository(StoryNodeEntity).count()).toBe(0);
    expect(await dataSource.getRepository(StoryChoiceEntity).count()).toBe(0);
    expect(await dataSource.getRepository(UserEntity).count()).toBe(0);
  });

  it('rejects invalid content before any database write', async () => {
    await expect(
      seedDatabase(env, {
        database: env.DB_TEST_DATABASE,
        contentDirectory: resolve(process.cwd(), 'content/does-not-exist'),
        seedDemoAccount: true,
      }),
    ).rejects.toBeInstanceOf(StorySeedValidationError);

    expect(await dataSource.getRepository(LocationEntity).count()).toBe(0);
    expect(await dataSource.getRepository(UserEntity).count()).toBe(0);
  });

  it('rejects seed when an old snapshot references content outside the manifest compatibility range', async () => {
    await insertLegacyContentAndUser();
    await dataSource.query(
      `INSERT INTO \`save_snapshot\` (\`playthrough_id\`, \`version\`, \`schema_version\`, \`content_version\`, \`status\`, \`location_id\`, \`layout_version\`, \`current_node_id\`, \`ending_node_id\`, \`snapshot_json\`) VALUES (100, 1, 1, '1.0.0', 'active', 'loc_legacy', 1, 'node_legacy', NULL, '{}')`,
    );

    await expect(
      seedDatabase(env, {
        database: env.DB_TEST_DATABASE,
        seedDemoAccount: false,
      }),
    ).rejects.toThrow(/超出 manifest 兼容范围/);

    expect(
      await dataSource.getRepository(LocationEntity).findOneBy({ id: 'loc_library' }),
    ).toBeNull();
    expect(await dataSource.getRepository(LocationEntity).count()).toBe(1);
    expect(await dataSource.getRepository(StoryNodeEntity).count()).toBe(1);
    expect(await dataSource.getRepository(UserEntity).count()).toBe(1);
  });

  it('rejects seed when a choice log references an old node outside the compatibility range', async () => {
    await insertLegacyContentAndUser();
    await dataSource.query(
      `INSERT INTO \`story_choice\` (\`id\`, \`node_id\`, \`text\`, \`next_node_id\`, \`sort_order\`, \`prerequisite_json\`, \`content_version\`) VALUES ('choice_legacy', 'node_legacy', '旧选项', NULL, 0, NULL, '0.9.0')`,
    );
    await dataSource.query(
      `INSERT INTO \`playthrough_choice_log\` (\`user_id\`, \`playthrough_id\`, \`idempotency_key\`, \`request_hash\`, \`node_id\`, \`choice_id\`, \`next_node_id\`, \`result_version\`, \`response_schema_version\`, \`result_json\`) VALUES (100, 100, 'legacy-key', ?, 'node_legacy', 'choice_legacy', NULL, 1, 1, '{}')`,
      [LEGACY_HASH64],
    );

    await expect(
      seedDatabase(env, {
        database: env.DB_TEST_DATABASE,
        seedDemoAccount: false,
      }),
    ).rejects.toThrow(/node_legacy/);

    expect(
      await dataSource.getRepository(LocationEntity).findOneBy({ id: 'loc_library' }),
    ).toBeNull();
    expect(await dataSource.getRepository(StoryNodeEntity).count()).toBe(1);
  });

  it('rejects seed when layout content changes without bumping layoutVersion', async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), 'vn-seed-layout-'));
    const contentDirectory = join(tempRoot, 'story');
    try {
      cpSync(resolve(process.cwd(), 'content/story'), contentDirectory, {
        recursive: true,
      });
      await seedDatabase(env, {
        database: env.DB_TEST_DATABASE,
        contentDirectory,
        seedDemoAccount: false,
      });
      const expected = must(
        (await loadValidatedRepositoryContent()).content.sceneLayouts.find(
          (layout) => layout.id === 'layout_library_v4',
        ),
      );

      const layoutFile = join(contentDirectory, 'scene-layouts.json');
      const layouts = JSON.parse(readFileSync(layoutFile, 'utf8')) as Array<{
        id: string;
        layout: { triggerZones: Array<{ bounds: { maxX: number } }> };
      }>;
      const targetLayout = layouts.find(
        (layout) => layout.id === 'layout_library_v4',
      );
      const targetZone = targetLayout?.layout.triggerZones[0];
      if (!targetLayout || !targetZone) {
        throw new Error('scene-layouts.json 缺少 layout_library_v4 触发区');
      }
      targetZone.bounds.maxX = 5;
      writeFileSync(layoutFile, JSON.stringify(layouts), 'utf8');

      await expect(
        seedDatabase(env, {
          database: env.DB_TEST_DATABASE,
          contentDirectory,
          seedDemoAccount: false,
        }),
      ).rejects.toThrow(/layoutVersion/);

      const stored = await dataSource
        .getRepository(SceneLayoutEntity)
        .findOneByOrFail({ id: 'layout_library_v4' });
      expect(stored.layoutJson).toEqual(expected.layout);
    } finally {
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
