import type { Server } from 'node:http';
import { Logger, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { configureApp } from '../configure-app';
import { loadEnv } from '../config/load-env';
import type { Env } from '../config/env';
import { PlaythroughChoiceLogEntity } from './entities/playthrough-choice-log.entity';
import { PlaythroughFragmentEntity } from './entities/playthrough-fragment.entity';
import { PlaythroughEntity } from './entities/playthrough.entity';
import { SaveService } from '../save/save.service';
import { SaveSnapshotEntity } from '../save/entities/save-snapshot.entity';
import { SceneLayoutEntity } from '../location/entities/scene-layout.entity';
import { seedDatabase } from '../database/seed/run-seed';
import {
  createTestDataSource,
  resetBusinessTables,
} from '../database/testing/test-database';

function getSetCookies(header: string | string[] | undefined): string[] {
  if (!header) {
    return [];
  }
  return Array.isArray(header) ? header : [header];
}

function cookiePair(setCookies: string[], name: string): string {
  const found = setCookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!found) {
    throw new Error(`missing Set-Cookie for ${name}`);
  }
  return found.split(';')[0] ?? '';
}

interface AuthContext {
  cookieHeader: string;
  csrfToken: string;
}

describe('vertical slice (real MySQL)', () => {
  let env: Env;
  let seedEnv: Env;
  let appEnv: Env;
  let demoPassword: string;
  let dataSource: DataSource;
  let app: INestApplication;
  let server: Server;

  beforeAll(async () => {
    env = loadEnv();
    if (!env.SEED_DEMO_PASSWORD) {
      throw new Error('集成测试需要配置 SEED_DEMO_PASSWORD（见 .env.example）');
    }
    demoPassword = env.SEED_DEMO_PASSWORD;
    seedEnv = { ...env, PASSWORD_HASH_ROUNDS: 10 };
    appEnv = { ...seedEnv, DB_DATABASE: env.DB_TEST_DATABASE };
    dataSource = await createTestDataSource(env);
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(appEnv)],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    if (dataSource?.isInitialized) {
      await resetBusinessTables(dataSource, env);
      await dataSource.destroy();
    }
  });

  let activePlaythroughId = '';

  async function resetAndSeed(): Promise<void> {
    activePlaythroughId = '';
    await resetBusinessTables(dataSource, env);
    await seedDatabase(seedEnv, {
      database: env.DB_TEST_DATABASE,
      seedDemoAccount: true,
    });
  }

  beforeEach(async () => {
    await resetAndSeed();
  });

  async function login(): Promise<AuthContext> {
    const response = await request(server)
      .post('/api/auth/login')
      .send({ username: 'demo_player', password: demoPassword });
    expect(response.status).toBe(200);
    const setCookies = getSetCookies(response.headers['set-cookie']);
    const csrfCookieName = (response.body as { csrfCookieName: string })
      .csrfCookieName;
    const csrfPair = cookiePair(setCookies, csrfCookieName);
    return {
      cookieHeader: `${cookiePair(setCookies, 'vn_session')}; ${csrfPair}`,
      csrfToken: csrfPair.slice(`${csrfCookieName}=`.length),
    };
  }

  function authenticatedPost(
    path: string,
    auth: AuthContext,
    playthroughId: string = activePlaythroughId,
  ): request.Test {
    const test = request(server)
      .post(path)
      .set('Cookie', auth.cookieHeader)
      .set('X-CSRF-Token', auth.csrfToken);
    const originalSend = (
      test.send as unknown as (body?: unknown) => request.Test
    ).bind(test);
    (test as unknown as { send: (body?: unknown) => request.Test }).send = (
      body?: unknown,
    ): request.Test => {
      const merged =
        body && typeof body === 'object' && !Array.isArray(body)
          ? { playthroughId, ...(body as Record<string, unknown>) }
          : body;
      return originalSend(merged);
    };
    return test;
  }

  async function createRoaming(): Promise<{
    auth: AuthContext;
    playthroughId: string;
  }> {
    const auth = await login();
    const created = await authenticatedPost('/api/playthroughs/new', auth);
    expect(created.status).toBe(201);
    activePlaythroughId = (created.body as { playthroughId: string }).playthroughId;
    return {
      auth,
      playthroughId: activePlaythroughId,
    };
  }

  async function reachEntryNode(): Promise<{
    auth: AuthContext;
    playthroughId: string;
  }> {
    const { auth, playthroughId } = await createRoaming();
    const entered = await authenticatedPost(
      '/api/playthroughs/enter-location',
      auth,
    ).send({ locationId: 'loc_library', expectedVersion: 1 });
    expect(entered.status).toBe(200);
    const triggered = await authenticatedPost(
      '/api/triggers/zone_library_notice/interact',
      auth,
    ).send({ expectedVersion: 1 });
    expect(triggered.status).toBe(200);
    expect(triggered.body).toMatchObject({
      version: 2,
      currentNodeId: 'node_library_01',
      visibleNode: { id: 'node_library_01', nodeType: 'story' },
    });
    return { auth, playthroughId };
  }

  async function advanceToFinalNode(auth: AuthContext): Promise<void> {
    const take = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_01',
      choiceId: 'choice_library_01_take',
      expectedVersion: 2,
      idempotencyKey: 'advance_take_0001',
    });
    expect(take.status).toBe(200);
    const proceed = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_02',
      choiceId: 'choice_library_02_continue',
      expectedVersion: 3,
      idempotencyKey: 'advance_continue_0001',
    });
    expect(proceed.status).toBe(200);
    expect(proceed.body).toMatchObject({ visibleNode: { id: 'node_library_final' } });
  }

  it('runs login -> new -> enter-location -> trigger -> choice -> auto-save -> replay -> refresh recovery', async () => {
    const auth = await login();
    const session = await request(server)
      .get('/api/auth/session')
      .set('Cookie', auth.cookieHeader);
    expect(session.status).toBe(200);
    expect(session.body).toMatchObject({
      authenticated: true,
      user: { username: 'demo_player' },
    });

    const created = await authenticatedPost('/api/playthroughs/new', auth);
    expect(created.status).toBe(201);
    const createdBody = created.body as {
      playthroughId: string;
      version: number;
      status: string;
      currentNodeId: string | null;
      visibleNode: unknown;
      layout: { triggerZones: { id: string }[] };
    };
    expect(createdBody).toMatchObject({
      version: 1,
      status: 'active',
      currentNodeId: null,
      visibleNode: null,
    });
    expect(createdBody.layout.triggerZones.map((zone) => zone.id)).toEqual([
      'zone_library_notice',
    ]);
    const playthroughId = createdBody.playthroughId;
    activePlaythroughId = playthroughId;

    const currentRoaming = await request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);
    expect(currentRoaming.status).toBe(200);
    expect(currentRoaming.body).toMatchObject({
      hasActivePlaythrough: true,
      playthrough: { version: 1, visibleNode: null, visibleChoices: [] },
    });

    const entered = await authenticatedPost(
      '/api/playthroughs/enter-location',
      auth,
    ).send({ locationId: 'loc_library', expectedVersion: 1 });
    expect(entered.status).toBe(200);
    expect(entered.body).toMatchObject({ version: 1, visibleNode: null });

    const triggered = await authenticatedPost(
      '/api/triggers/zone_library_notice/interact',
      auth,
    ).send({ expectedVersion: 1 });
    expect(triggered.status).toBe(200);
    expect(triggered.body).toMatchObject({
      version: 2,
      currentNodeId: 'node_library_01',
      visibleNode: { id: 'node_library_01', nodeType: 'story' },
      visibleChoices: expect.any(Array) as unknown,
    });
    expect(
      (triggered.body as { visibleChoices: { id: string }[] }).visibleChoices.map(
        (choice) => choice.id,
      ),
    ).toEqual(['choice_library_01_take', 'choice_library_01_leave']);

    const choiceBody = {
      nodeId: 'node_library_01',
      choiceId: 'choice_library_01_take',
      expectedVersion: 2,
      idempotencyKey: 'slice_choice_0001',
    };
    const chosen = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send(choiceBody);
    expect(chosen.status).toBe(200);
    expect(chosen.body).toMatchObject({
      version: 3,
      currentNodeId: 'node_library_02',
      visibleNode: { id: 'node_library_02', nodeType: 'story' },
      newFragmentIds: ['frag_library_notice'],
    });
    expect(
      (chosen.body as { fragments: { id: string }[] }).fragments.map(
        (fragment) => fragment.id,
      ),
    ).toEqual(['frag_library_notice']);

    const playthrough = await dataSource
      .getRepository(PlaythroughEntity)
      .findOneByOrFail({ id: playthroughId });
    expect(playthrough).toMatchObject({
      version: 3,
      status: 'active',
      currentNodeId: 'node_library_02',
    });

    const logs = await dataSource
      .getRepository(PlaythroughChoiceLogEntity)
      .find({ where: { playthroughId } });
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatchObject({
      userId: playthrough.userId,
      idempotencyKey: 'slice_choice_0001',
      nodeId: 'node_library_01',
      choiceId: 'choice_library_01_take',
      nextNodeId: 'node_library_02',
      resultVersion: 3,
      responseSchemaVersion: 1,
    });
    expect(logs[0]?.requestHash).toMatch(/^[0-9a-f]{64}$/);

    const snapshots = await dataSource
      .getRepository(SaveSnapshotEntity)
      .find({ where: { playthroughId }, order: { version: 'ASC' } });
    expect(snapshots.map((snapshot) => snapshot.version)).toEqual([1, 2, 3]);
    expect(snapshots[2]).toMatchObject({
      version: 3,
      schemaVersion: 1,
      contentVersion: '1.0.0',
      status: 'active',
      locationId: 'loc_library',
      layoutVersion: 1,
      currentNodeId: 'node_library_02',
      endingNodeId: null,
    });
    expect(snapshots[2]?.snapshotJson).toMatchObject({
      status: 'active',
      locationId: 'loc_library',
      layoutVersion: 1,
      currentNodeId: 'node_library_02',
      endingNodeId: null,
      consumedNodeIds: ['node_library_01'],
      fragmentIds: ['frag_library_notice'],
    });

    const replay = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send(choiceBody);
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(chosen.body);
    expect(
      await dataSource
        .getRepository(PlaythroughChoiceLogEntity)
        .count({ where: { playthroughId } }),
    ).toBe(1);
    expect(
      await dataSource
        .getRepository(SaveSnapshotEntity)
        .count({ where: { playthroughId } }),
    ).toBe(3);

    const conflict = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({ ...choiceBody, choiceId: 'choice_library_01_leave' });
    expect(conflict.status).toBe(409);
    expect(conflict.body).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });

    const recovered = await request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);
    expect(recovered.status).toBe(200);
    expect(recovered.body).toMatchObject({
      hasActivePlaythrough: true,
      playthrough: {
        playthroughId,
        version: 3,
        currentNodeId: 'node_library_02',
        visibleNode: { id: 'node_library_02' },
        newFragmentIds: [],
      },
    });
    expect(
      (
        recovered.body as {
          playthrough: { fragments: { id: string }[] };
        }
      ).playthrough.fragments.map((fragment) => fragment.id),
    ).toEqual(['frag_library_notice']);
  });

  it('reaches the true ending and restores ended state from the fact source', async () => {
    const { auth } = await reachEntryNode();
    const take = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_01',
      choiceId: 'choice_library_01_take',
      expectedVersion: 2,
      idempotencyKey: 'slice_true_0001',
    });
    expect(take.status).toBe(200);
    const proceed = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_02',
      choiceId: 'choice_library_02_continue',
      expectedVersion: 3,
      idempotencyKey: 'slice_true_0002',
    });
    expect(proceed.status).toBe(200);
    expect(proceed.body).toMatchObject({
      version: 4,
      visibleNode: { id: 'node_library_final' },
    });
    const ending = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_final',
      choiceId: 'choice_library_final_true',
      expectedVersion: 4,
      idempotencyKey: 'slice_true_0003',
    });
    expect(ending.status).toBe(200);
    expect(ending.body).toMatchObject({
      version: 5,
      status: 'ended',
      endingNodeId: 'ending_library_true',
      endingType: 'true',
      visibleNode: { id: 'ending_library_true', nodeType: 'ending' },
      visibleChoices: [],
    });

    const retry = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_final',
      choiceId: 'choice_library_final_true',
      expectedVersion: 4,
      idempotencyKey: 'slice_true_0003',
    });
    expect(retry.status).toBe(200);
    expect(retry.body).toEqual(ending.body);

    const current = await request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);
    expect(current.status).toBe(200);
    expect(current.body).toMatchObject({
      hasActivePlaythrough: false,
      playthrough: {
        status: 'ended',
        version: 5,
        endingNodeId: 'ending_library_true',
        endingType: 'true',
        visibleNode: { id: 'ending_library_true' },
        visibleChoices: [],
      },
    });
  });

  it('only advances once under concurrent choice submissions', async () => {
    const { auth, playthroughId } = await reachEntryNode();
    const base = {
      nodeId: 'node_library_01',
      choiceId: 'choice_library_01_take',
      expectedVersion: 2,
    };
    const [first, second] = await Promise.all([
      authenticatedPost('/api/playthroughs/current/choices', auth).send({
        ...base,
        idempotencyKey: 'concurrent_key_a',
      }),
      authenticatedPost('/api/playthroughs/current/choices', auth).send({
        ...base,
        idempotencyKey: 'concurrent_key_b',
      }),
    ]);

    expect([first.status, second.status].sort()).toEqual([200, 409]);
    if (first.status === 200) {
      expect(first.body).toMatchObject({ version: 3 });
    } else {
      expect(second.body).toMatchObject({ version: 3 });
    }
    expect(
      await dataSource
        .getRepository(PlaythroughChoiceLogEntity)
        .count({ where: { playthroughId } }),
    ).toBe(1);
    expect(
      await dataSource
        .getRepository(SaveSnapshotEntity)
        .count({ where: { playthroughId } }),
    ).toBe(3);
    expect(
      (await dataSource
        .getRepository(PlaythroughEntity)
        .findOneByOrFail({ id: playthroughId })),
    ).toMatchObject({ version: 3, currentNodeId: 'node_library_02' });
  });

  it('rolls back playthrough, fragments, choice log and snapshot when checkpoint write fails', async () => {
    const { auth, playthroughId } = await reachEntryNode();
    const saveService = app.get(SaveService);
    const errorSpy = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);
    const checkpointSpy = jest
      .spyOn(saveService, 'createCheckpoint')
      .mockRejectedValueOnce(new Error('injected checkpoint failure'));
    const body = {
      nodeId: 'node_library_01',
      choiceId: 'choice_library_01_take',
      expectedVersion: 2,
      idempotencyKey: 'rollback_key_0001',
    };

    const failed = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send(body);
    checkpointSpy.mockRestore();
    errorSpy.mockRestore();
    expect(failed.status).toBe(500);
    expect(failed.body).toMatchObject({ code: 'INTERNAL_SERVER_ERROR' });

    const playthrough = await dataSource
      .getRepository(PlaythroughEntity)
      .findOneByOrFail({ id: playthroughId });
    expect(playthrough).toMatchObject({
      version: 2,
      currentNodeId: 'node_library_01',
      status: 'active',
    });
    expect(
      await dataSource
        .getRepository(PlaythroughFragmentEntity)
        .count({ where: { playthroughId } }),
    ).toBe(0);
    expect(
      await dataSource
        .getRepository(PlaythroughChoiceLogEntity)
        .count({ where: { playthroughId } }),
    ).toBe(0);
    expect(
      await dataSource
        .getRepository(SaveSnapshotEntity)
        .count({ where: { playthroughId } }),
    ).toBe(2);

    const retried = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send(body);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({ version: 3 });
  });

  it('rejects reusing an old playthrough idempotency key in a new playthrough but replays the original ended playthrough', async () => {
    const { auth, playthroughId: firstPlaythroughId } = await reachEntryNode();
    await advanceToFinalNode(auth);
    const ending = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_final',
      choiceId: 'choice_library_final_true',
      expectedVersion: 4,
      idempotencyKey: 'cross_playthrough_key_0001',
    });
    expect(ending.status).toBe(200);

    const created = await authenticatedPost('/api/playthroughs/new', auth);
    expect(created.status).toBe(201);
    const secondPlaythroughId = (created.body as { playthroughId: string })
      .playthroughId;
    activePlaythroughId = secondPlaythroughId;
    const reused = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_final',
      choiceId: 'choice_library_final_true',
      expectedVersion: 4,
      idempotencyKey: 'cross_playthrough_key_0001',
    });

    expect(reused.status).toBe(409);
    expect(reused.body).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });

    const replay = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
      firstPlaythroughId,
    ).send({
      nodeId: 'node_library_final',
      choiceId: 'choice_library_final_true',
      expectedVersion: 4,
      idempotencyKey: 'cross_playthrough_key_0001',
    });
    expect(replay.status).toBe(200);
    expect(replay.body).toEqual(ending.body);

    expect(
      await dataSource
        .getRepository(PlaythroughEntity)
        .findOneByOrFail({ id: secondPlaythroughId }),
    ).toMatchObject({ version: 1, currentNodeId: null, status: 'active' });
    expect(
      await dataSource
        .getRepository(PlaythroughChoiceLogEntity)
        .count({ where: { playthroughId: secondPlaythroughId } }),
    ).toBe(0);
    expect(
      await dataSource
        .getRepository(SaveSnapshotEntity)
        .count({ where: { playthroughId: secondPlaythroughId } }),
    ).toBe(1);
  });

  it('replays the same ending request when concurrent retries use one idempotency key', async () => {
    const { auth, playthroughId } = await reachEntryNode();
    await advanceToFinalNode(auth);
    const body = {
      nodeId: 'node_library_final',
      choiceId: 'choice_library_final_true',
      expectedVersion: 4,
      idempotencyKey: 'same_key_ending_0001',
    };
    const [first, second] = await Promise.all([
      authenticatedPost('/api/playthroughs/current/choices', auth).send(body),
      authenticatedPost('/api/playthroughs/current/choices', auth).send(body),
    ]);

    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(second.body).toEqual(first.body);
    expect(
      await dataSource
        .getRepository(PlaythroughChoiceLogEntity)
        .count({ where: { playthroughId } }),
    ).toBe(3);
    expect(
      await dataSource
        .getRepository(SaveSnapshotEntity)
        .count({ where: { playthroughId } }),
    ).toBe(5);
    expect(
      await dataSource
        .getRepository(PlaythroughEntity)
        .findOneByOrFail({ id: playthroughId }),
    ).toMatchObject({ version: 5, status: 'ended' });
  });

  it('returns a consistent version when submitChoice and getCurrent interleave', async () => {
    const { auth } = await reachEntryNode();
    const choice = authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_01',
      choiceId: 'choice_library_01_take',
      expectedVersion: 2,
      idempotencyKey: 'read_consistency_0001',
    });
    const current = request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);

    const [choiceResponse, currentResponse] = await Promise.all([choice, current]);

    expect(choiceResponse.status).toBe(200);
    expect(currentResponse.status).toBe(200);
    const version = (currentResponse.body as { playthrough: { version: number } })
      .playthrough.version;
    expect([2, 3]).toContain(version);
    const visibleNode = (
      currentResponse.body as { playthrough: { visibleNode: { id: string } } }
    ).playthrough.visibleNode;
    expect(visibleNode.id).toBe(
      version === 2 ? 'node_library_01' : 'node_library_02',
    );
  });

  it('rejects incompatible or inconsistent checkpoints before any write', async () => {
    const cases: Array<{
      name: string;
      state: 'roaming' | 'dialogue';
      status: number;
      code: string;
      mutate: (playthroughId: string) => Promise<void>;
    }> = [
      {
        name: 'old contentVersion',
        state: 'roaming',
        status: 409,
        code: 'SAVE_CONTENT_INCOMPATIBLE',
        mutate: async (playthroughId) => {
          const repository = dataSource.getRepository(SaveSnapshotEntity);
          const snapshot = await repository.findOneByOrFail({
            playthroughId,
            version: 1,
          });
          await repository.update({ id: snapshot.id }, { contentVersion: '0.9.0' });
        },
      },
      {
        name: 'old schemaVersion',
        state: 'roaming',
        status: 409,
        code: 'SAVE_SCHEMA_UNSUPPORTED',
        mutate: async (playthroughId) => {
          const repository = dataSource.getRepository(SaveSnapshotEntity);
          const snapshot = await repository.findOneByOrFail({
            playthroughId,
            version: 1,
          });
          await repository.update({ id: snapshot.id }, { schemaVersion: 2 });
        },
      },
      {
        name: 'incompatible layoutVersion',
        state: 'roaming',
        status: 409,
        code: 'LAYOUT_INCOMPATIBLE',
        mutate: async (playthroughId) => {
          const layoutRepository = dataSource.getRepository(SceneLayoutEntity);
          const current = await layoutRepository.findOneByOrFail({
            id: 'layout_library_v1',
          });
          await layoutRepository.save(
            layoutRepository.create({
              id: 'layout_library_v2',
              locationId: 'loc_library',
              layoutVersion: 2,
              schemaVersion: 1,
              compatibleFromVersion: 2,
              layoutJson: current.layoutJson,
              contentVersion: '1.0.0',
            }),
          );
          const snapshotRepository = dataSource.getRepository(SaveSnapshotEntity);
          const snapshot = await snapshotRepository.findOneByOrFail({
            playthroughId,
            version: 1,
          });
          await snapshotRepository.update({ id: snapshot.id }, { layoutVersion: 1 });
        },
      },
      {
        name: 'checkpoint inconsistent with facts',
        state: 'dialogue',
        status: 500,
        code: 'DATA_INTEGRITY_ERROR',
        mutate: async (playthroughId) => {
          const repository = dataSource.getRepository(SaveSnapshotEntity);
          const snapshot = await repository.findOneByOrFail({
            playthroughId,
            version: 2,
          });
          await repository.update(
            { id: snapshot.id },
            {
              snapshotJson: {
                ...snapshot.snapshotJson,
                fragmentIds: ['frag_other'],
              },
            },
          );
        },
      },
    ];

    for (const testCase of cases) {
      await resetAndSeed();
      const prepared =
        testCase.state === 'roaming'
          ? await createRoaming()
          : await reachEntryNode();
      const expectedVersion = testCase.state === 'roaming' ? 1 : 2;
      await testCase.mutate(prepared.playthroughId);

      const responses =
        testCase.state === 'roaming'
          ? [
              await authenticatedPost(
                '/api/playthroughs/enter-location',
                prepared.auth,
              ).send({ locationId: 'loc_library', expectedVersion }),
              await authenticatedPost(
                '/api/triggers/zone_library_notice/interact',
                prepared.auth,
              ).send({ expectedVersion }),
            ]
          : [
              await authenticatedPost(
                '/api/playthroughs/current/choices',
                prepared.auth,
              ).send({
                nodeId: 'node_library_01',
                choiceId: 'choice_library_01_take',
                expectedVersion,
                idempotencyKey: `checkpoint_${testCase.code.toLowerCase()}`,
              }),
            ];

      for (const response of responses) {
        expect(response.status).toBe(testCase.status);
        expect(response.body).toMatchObject({ code: testCase.code });
      }
      expect(
        await dataSource
          .getRepository(PlaythroughEntity)
          .findOneByOrFail({ id: prepared.playthroughId }),
      ).toMatchObject({
        version: expectedVersion,
        currentNodeId:
          testCase.state === 'roaming' ? null : 'node_library_01',
      });
    }
  });
});
