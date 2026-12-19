import bcrypt from 'bcryptjs';
import { resolve } from 'node:path';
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

  beforeAll(async () => {
    env = loadEnv();
    dataSource = await createTestDataSource(env);
  });

  afterAll(async () => {
    if (dataSource?.isInitialized) {
      await resetBusinessTables(dataSource);
      await dataSource.destroy();
    }
  });

  beforeEach(async () => {
    await resetBusinessTables(dataSource);
  });

  it('seeds content and demo user idempotently with bcrypt hash', async () => {
    const validation = await loadValidatedRepositoryContent();
    const expectedContent = validation.content;

    const first = await seedDatabase(env, { database: env.DB_TEST_DATABASE });
    expect(first.content).toEqual({
      contentVersion: '1.0.0',
      locations: 1,
      fragments: 1,
      sceneLayouts: 1,
      storyNodes: 6,
      storyChoices: 5,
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
      contentVersion: '1.0.0',
    });

    const layout = await dataSource
      .getRepository(SceneLayoutEntity)
      .findOneByOrFail({ id: 'layout_library_v1' });
    expect(layout.contentVersion).toBe('1.0.0');
    expect(layout.layoutJson).toEqual(
      must(expectedContent.sceneLayouts[0]).layout,
    );

    const choice = await dataSource
      .getRepository(StoryChoiceEntity)
      .findOneByOrFail({ id: 'choice_library_final_true' });
    expect(choice.prerequisiteJson).toEqual({
      type: 'fragment_count',
      op: 'gte',
      value: 1,
    });

    expect(await locationRepository.count()).toBe(1);
    expect(await dataSource.getRepository(FragmentEntity).count()).toBe(1);
    expect(await dataSource.getRepository(SceneLayoutEntity).count()).toBe(1);
    expect(await dataSource.getRepository(StoryNodeEntity).count()).toBe(6);
    expect(await dataSource.getRepository(StoryChoiceEntity).count()).toBe(5);

    const userRepository = dataSource.getRepository(UserEntity);
    expect(await userRepository.count()).toBe(1);
    const user = await userRepository
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.username = :username', { username: DEMO_ACCOUNT.username })
      .getOneOrFail();
    expect(user.displayName).toBe(DEMO_ACCOUNT.displayName);
    expect(user.passwordHash.startsWith('$2b$')).toBe(true);
    expect(bcrypt.getRounds(user.passwordHash)).toBe(env.PASSWORD_HASH_ROUNDS);
    await expect(
      bcrypt.compare(DEMO_ACCOUNT.password, user.passwordHash),
    ).resolves.toBe(true);
    await expect(
      bcrypt.compare('wrong-password', user.passwordHash),
    ).resolves.toBe(false);

    const second = await seedDatabase(env, { database: env.DB_TEST_DATABASE });
    expect(second.demoUser).toEqual({
      username: DEMO_ACCOUNT.username,
      created: false,
    });
    expect(await userRepository.count()).toBe(1);
    expect(await locationRepository.count()).toBe(1);
    expect(await dataSource.getRepository(StoryNodeEntity).count()).toBe(6);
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
        sortOrder: 2,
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

    await seedDatabase(env, { database: env.DB_TEST_DATABASE });

    const currentLocation = await locationRepository.findOneByOrFail({
      id: 'loc_library',
    });
    expect(currentLocation.name).toBe('图书馆');
    expect(currentLocation.contentVersion).toBe('1.0.0');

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
        await seedDemoUser(manager, env.PASSWORD_HASH_ROUNDS);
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
      }),
    ).rejects.toBeInstanceOf(StorySeedValidationError);

    expect(await dataSource.getRepository(LocationEntity).count()).toBe(0);
    expect(await dataSource.getRepository(UserEntity).count()).toBe(0);
  });
});
