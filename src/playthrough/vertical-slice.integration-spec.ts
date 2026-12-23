import type { Server } from 'node:http';
import { Logger, type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import type { DataSource } from 'typeorm';
import { AppModule } from '../app.module';
import { UserEntity } from '../auth/entities/user.entity';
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
import { resolve } from 'node:path';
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

  async function login(
    username: string = 'demo_player',
    password: string = demoPassword,
  ): Promise<AuthContext> {
    const response = await request(server)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username, password });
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
    expect(entered.body).toMatchObject({ version: 2 });
    const triggered = await authenticatedPost(
      '/api/triggers/zone_library_notice/interact',
      auth,
    ).send({ expectedVersion: 2 });
    expect(triggered.status).toBe(200);
    expect(triggered.body).toMatchObject({
      version: 3,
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
      expectedVersion: 3,
      idempotencyKey: 'advance_take_0001',
    });
    expect(take.status).toBe(200);
    const proceed = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_02',
      choiceId: 'choice_library_02_continue',
      expectedVersion: 4,
      idempotencyKey: 'advance_continue_0001',
    });
    expect(proceed.status).toBe(200);
    expect(proceed.body).toMatchObject({ visibleNode: { id: 'node_library_final' } });
  }

  async function playTriggerChain(
    auth: AuthContext,
    options: {
      locationId?: string;
      zoneId: string;
      entryNodeId: string;
      choices: string[];
      startVersion: number;
      keyPrefix: string;
      endsInDialogue?: boolean;
    },
  ): Promise<number> {
    let version = options.startVersion;
    if (options.locationId) {
      const entered = await authenticatedPost(
        '/api/playthroughs/enter-location',
        auth,
      ).send({ locationId: options.locationId, expectedVersion: version });
      expect(entered.status).toBe(200);
      version += 1;
    }
    const triggered: request.Response = await authenticatedPost(
      `/api/triggers/${options.zoneId}/interact`,
      auth,
    ).send({ expectedVersion: version });
    expect(triggered.status).toBe(200);
    expect(triggered.body).toMatchObject({ currentNodeId: options.entryNodeId });
    version += 1;
    let currentNodeId: string | null = options.entryNodeId;
    for (const [index, choiceId] of options.choices.entries()) {
      const chosen: request.Response = await authenticatedPost(
        '/api/playthroughs/current/choices',
        auth,
      ).send({
        nodeId: currentNodeId as string,
        choiceId,
        expectedVersion: version,
        idempotencyKey: `${options.keyPrefix}_${index}`,
      });
      expect(chosen.status).toBe(200);
      version += 1;
      currentNodeId =
        (chosen.body as { currentNodeId: string | null }).currentNodeId ?? null;
    }
    if (options.endsInDialogue !== false) {
      expect(currentNodeId).toBeNull();
    }
    return version;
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

    const unauthorizedLocations = await request(server).get('/api/locations');
    expect(unauthorizedLocations.status).toBe(401);

    const locations = await request(server)
      .get('/api/locations')
      .set('Cookie', auth.cookieHeader);
    expect(locations.status).toBe(200);
    expect(
      (locations.body as { id: string }[]).map((item) => item.id),
    ).toEqual(['loc_campus', 'loc_library', 'loc_old_building', 'loc_rooftop']);

    const created = await authenticatedPost('/api/playthroughs/new', auth);
    expect(created.status).toBe(201);
    const createdBody = created.body as {
      playthroughId: string;
      version: number;
      status: string;
      currentNodeId: string | null;
      visibleNode: unknown;
      layout: {
        triggerZones: { id: string }[];
        portals: { id: string; targetLocationId: string }[];
      };
    };
    expect(createdBody).toMatchObject({
      version: 1,
      status: 'active',
      currentNodeId: null,
      visibleNode: null,
    });
    expect(createdBody.layout.triggerZones.map((zone) => zone.id)).toEqual([
      'zone_campus_notice',
    ]);
    expect(
      createdBody.layout.portals.map((portal) => [
        portal.id,
        portal.targetLocationId,
      ]),
    ).toEqual([
      ['portal_campus_library', 'loc_library'],
      ['portal_campus_old_building', 'loc_old_building'],
      ['portal_campus_rooftop', 'loc_rooftop'],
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
    expect(entered.body).toMatchObject({ version: 2, visibleNode: null });

    const triggered = await authenticatedPost(
      '/api/triggers/zone_library_notice/interact',
      auth,
    ).send({ expectedVersion: 2 });
    expect(triggered.status).toBe(200);
    expect(triggered.body).toMatchObject({
      version: 3,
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
      expectedVersion: 3,
      idempotencyKey: 'slice_choice_0001',
    };
    const chosen = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send(choiceBody);
    expect(chosen.status).toBe(200);
    expect(chosen.body).toMatchObject({
      version: 4,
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
      version: 4,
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
      resultVersion: 4,
      responseSchemaVersion: 1,
    });
    expect(logs[0]?.requestHash).toMatch(/^[0-9a-f]{64}$/);

    const snapshots = await dataSource
      .getRepository(SaveSnapshotEntity)
      .find({ where: { playthroughId }, order: { version: 'ASC' } });
    expect(snapshots.map((snapshot) => snapshot.version)).toEqual([1, 2, 3, 4]);
    expect(snapshots[3]).toMatchObject({
      version: 4,
      schemaVersion: 1,
      contentVersion: '2.3.0',
      status: 'active',
      locationId: 'loc_library',
      layoutVersion: 4,
      currentNodeId: 'node_library_02',
      endingNodeId: null,
    });
    expect(snapshots[3]?.snapshotJson).toMatchObject({
      status: 'active',
      locationId: 'loc_library',
      layoutVersion: 4,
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
    ).toBe(4);

    const conflict = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({ ...choiceBody, choiceId: 'choice_library_01_leave' });
    expect(conflict.status).toBe(409);
    expect(conflict.body).toMatchObject({ code: 'IDEMPOTENCY_CONFLICT' });

    const earlyProgress = await request(server)
      .get('/api/playthroughs/current/progress')
      .set('Cookie', auth.cookieHeader);
    expect(earlyProgress.status).toBe(200);
    expect(earlyProgress.body).toMatchObject({
      hasActivePlaythrough: true,
      status: 'active',
      currentLocationId: 'loc_library',
      collectedFragmentCount: 1,
      totalFragmentCount: 5,
    });
    expect(
      (
        earlyProgress.body as {
          locations: { id: string; visited: boolean; completedZones: number }[];
        }
      ).locations.map((location) => [
        location.id,
        location.visited,
        location.completedZones,
      ]),
    ).toEqual([
      ['loc_campus', true, 0],
      ['loc_library', true, 1],
      ['loc_old_building', false, 0],
      ['loc_rooftop', false, 0],
    ]);

    const recovered = await request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);
    expect(recovered.status).toBe(200);
    expect(recovered.body).toMatchObject({
      hasActivePlaythrough: true,
      playthrough: {
        playthroughId,
        version: 4,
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

  it('reaches the true ending after collecting fragments across locations', async () => {
    const { auth } = await createRoaming();

    // 校园公告栏信息触发区（无碎片，退回漫游）
    let version = await playTriggerChain(auth, {
      zoneId: 'zone_campus_notice',
      entryNodeId: 'node_campus_notice_01',
      choices: ['choice_campus_notice_01_ok'],
      startVersion: 1,
      keyPrefix: 'slice_true_campus',
    });

    // 旧教学楼：黑板 + 储物柜（2 个碎片）
    version = await playTriggerChain(auth, {
      locationId: 'loc_old_building',
      zoneId: 'zone_building_blackboard',
      entryNodeId: 'node_building_bb_01',
      choices: [
        'choice_building_bb_01_read',
        'choice_building_bb_02_next',
        'choice_building_bb_03_next',
        'choice_building_bb_04_done',
      ],
      startVersion: version,
      keyPrefix: 'slice_true_bb',
    });
    version = await playTriggerChain(auth, {
      zoneId: 'zone_building_lockers',
      entryNodeId: 'node_building_lk_01',
      choices: [
        'choice_building_lk_01_pull',
        'choice_building_lk_02_next',
        'choice_building_lk_03_next',
        'choice_building_lk_04_done',
      ],
      startVersion: version,
      keyPrefix: 'slice_true_lk',
    });

    // 天台：水箱 + 围栏（2 个碎片）
    version = await playTriggerChain(auth, {
      locationId: 'loc_rooftop',
      zoneId: 'zone_rooftop_tank',
      entryNodeId: 'node_rooftop_tk_01',
      choices: [
        'choice_rooftop_tk_01_open',
        'choice_rooftop_tk_02_next',
        'choice_rooftop_tk_03_next',
        'choice_rooftop_tk_04_done',
      ],
      startVersion: version,
      keyPrefix: 'slice_true_tk',
    });
    version = await playTriggerChain(auth, {
      zoneId: 'zone_rooftop_fence',
      entryNodeId: 'node_rooftop_fn_01',
      choices: [
        'choice_rooftop_fn_01_inspect',
        'choice_rooftop_fn_02_next',
        'choice_rooftop_fn_03_next',
        'choice_rooftop_fn_04_done',
      ],
      startVersion: version,
      keyPrefix: 'slice_true_fn',
    });

    // 回到图书馆：collect 第 5 个碎片（4 个来自其他地点）后进入 final，gte 4 可用
    version = await playTriggerChain(auth, {
      locationId: 'loc_library',
      zoneId: 'zone_library_notice',
      entryNodeId: 'node_library_01',
      choices: ['choice_library_01_take', 'choice_library_02_continue'],
      startVersion: version,
      keyPrefix: 'slice_true_lib',
      endsInDialogue: false,
    });

    const beforeEnding = await request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);
    expect(beforeEnding.status).toBe(200);
    const state = (
      beforeEnding.body as {
        playthrough: {
          version: number;
          visibleNode: { id: string } | null;
          fragments: { id: string }[];
        };
      }
    ).playthrough;
    expect(state.visibleNode?.id).toBe('node_library_final');
    expect(state.version).toBe(version);
    expect(state.fragments).toHaveLength(5);

    const ending = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_final',
      choiceId: 'choice_library_final_true',
      expectedVersion: version,
      idempotencyKey: 'slice_true_final',
    });
    expect(ending.status).toBe(200);
    expect(ending.body).toMatchObject({
      version: version + 1,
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
      expectedVersion: version,
      idempotencyKey: 'slice_true_final',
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
        version: version + 1,
        endingNodeId: 'ending_library_true',
        endingType: 'true',
        visibleNode: { id: 'ending_library_true' },
        visibleChoices: [],
      },
    });

    const progress = await request(server)
      .get('/api/playthroughs/current/progress')
      .set('Cookie', auth.cookieHeader);
    expect(progress.status).toBe(200);
    const progressBody = progress.body as {
      hasActivePlaythrough: boolean;
      status: string;
      collectedFragmentCount: number;
      totalFragmentCount: number;
      fragments: { id: string; collected: boolean }[];
      locations: {
        id: string;
        visited: boolean;
        completedZones: number;
        totalZones: number;
        zones: { id: string; completed: boolean }[];
      }[];
    };
    expect(progressBody.hasActivePlaythrough).toBe(false);
    expect(progressBody.status).toBe('ended');
    expect(progressBody).toMatchObject({
      collectedFragmentCount: 5,
      totalFragmentCount: 5,
    });
    expect(progressBody.fragments.every((fragment) => fragment.collected)).toBe(
      true,
    );
    expect(
      progressBody.locations.map((location) => [
        location.id,
        location.visited,
        location.completedZones,
        location.totalZones,
      ]),
    ).toEqual([
      ['loc_campus', true, 1, 1],
      ['loc_library', true, 1, 1],
      ['loc_old_building', true, 2, 2],
      ['loc_rooftop', true, 2, 2],
    ]);
    expect(
      progressBody.locations.every((location) =>
        location.zones.every((zone) => zone.completed),
      ),
    ).toBe(true);
  });

  it('only advances once under concurrent choice submissions', async () => {
    const { auth, playthroughId } = await reachEntryNode();
    const base = {
      nodeId: 'node_library_01',
      choiceId: 'choice_library_01_take',
      expectedVersion: 3,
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
      expect(first.body).toMatchObject({ version: 4 });
    } else {
      expect(second.body).toMatchObject({ version: 4 });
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
    ).toBe(4);
    expect(
      (await dataSource
        .getRepository(PlaythroughEntity)
        .findOneByOrFail({ id: playthroughId })),
    ).toMatchObject({ version: 4, currentNodeId: 'node_library_02' });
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
      expectedVersion: 3,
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
      version: 3,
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
    ).toBe(3);

    const retried = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send(body);
    expect(retried.status).toBe(200);
    expect(retried.body).toMatchObject({ version: 4 });
  });

  it('rejects reusing an old playthrough idempotency key in a new playthrough but replays the original ended playthrough', async () => {
    const { auth, playthroughId: firstPlaythroughId } = await reachEntryNode();
    await advanceToFinalNode(auth);
    const ending = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_final',
      choiceId: 'choice_library_final_normal',
      expectedVersion: 5,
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
      choiceId: 'choice_library_final_normal',
      expectedVersion: 5,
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
      choiceId: 'choice_library_final_normal',
      expectedVersion: 5,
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
      choiceId: 'choice_library_final_normal',
      expectedVersion: 5,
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
    ).toBe(6);
    expect(
      await dataSource
        .getRepository(PlaythroughEntity)
        .findOneByOrFail({ id: playthroughId }),
    ).toMatchObject({ version: 6, status: 'ended' });
  });

  it('returns a consistent version when submitChoice and getCurrent interleave', async () => {
    const { auth } = await reachEntryNode();
    const choice = authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_01',
      choiceId: 'choice_library_01_take',
      expectedVersion: 3,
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
    expect([3, 4]).toContain(version);
    const visibleNode = (
      currentResponse.body as { playthrough: { visibleNode: { id: string } } }
    ).playthrough.visibleNode;
    expect(visibleNode.id).toBe(
      version === 3 ? 'node_library_01' : 'node_library_02',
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
        name: 'legacy schemaVersion 0 without a registered migration',
        state: 'roaming',
        status: 409,
        code: 'SAVE_SCHEMA_UNSUPPORTED',
        mutate: async (playthroughId) => {
          const repository = dataSource.getRepository(SaveSnapshotEntity);
          const snapshot = await repository.findOneByOrFail({
            playthroughId,
            version: 1,
          });
          await repository.update({ id: snapshot.id }, { schemaVersion: 0 });
        },
      },
      {
        name: 'incompatible layoutVersion',
        state: 'roaming',
        status: 409,
        code: 'LAYOUT_INCOMPATIBLE',
        mutate: async () => {
          // 新游戏出生在校园布局 layout_campus_v1（layoutVersion=1）；插入一个
          // compatibleFromVersion=2 的 v2 布局使其成为“当前布局”后，
          // 存档的 layoutVersion=1 不在兼容范围内，触发 LAYOUT_INCOMPATIBLE。
          const layoutRepository = dataSource.getRepository(SceneLayoutEntity);
          const current = await layoutRepository.findOneByOrFail({
            id: 'layout_campus_v1',
          });
          await layoutRepository.save(
            layoutRepository.create({
              id: 'layout_campus_v2',
              locationId: 'loc_campus',
              layoutVersion: 2,
              schemaVersion: 1,
              compatibleFromVersion: 2,
              layoutJson: current.layoutJson,
              contentVersion: '2.3.0',
            }),
          );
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
            version: 3,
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
      const expectedVersion = testCase.state === 'roaming' ? 1 : 3;
      await testCase.mutate(prepared.playthroughId);

      const responses =
        testCase.state === 'roaming'
          ? [
              await authenticatedPost(
                '/api/playthroughs/enter-location',
                prepared.auth,
              ).send({ locationId: 'loc_library', expectedVersion }),
              await authenticatedPost(
                '/api/triggers/zone_campus_notice/interact',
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

  it('follows an optional side branch and returns to the main chain', async () => {
    const { auth } = await createRoaming();

    const version = await playTriggerChain(auth, {
      locationId: 'loc_old_building',
      zoneId: 'zone_building_blackboard',
      entryNodeId: 'node_building_bb_01',
      choices: [
        'choice_building_bb_01_side',
        'choice_building_bb_01_side_back',
        'choice_building_bb_02_next',
        'choice_building_bb_03_next',
        'choice_building_bb_04_done',
      ],
      startVersion: 1,
      keyPrefix: 'slice_side_bb',
    });

    const current = await request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);
    expect(current.status).toBe(200);
    expect(current.body).toMatchObject({
      hasActivePlaythrough: true,
      playthrough: {
        version,
        currentNodeId: null,
        location: { id: 'loc_old_building' },
        fragments: [
          {
            id: 'frag_chalk_note',
            name: '半块粉笔与字条',
          },
        ],
      },
    });
  });

  it('reaches the normal ending and rejects unmet final prerequisites without side effects', async () => {
    const { auth, playthroughId } = await reachEntryNode();
    await advanceToFinalNode(auth);

    const before = await request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);
    expect(before.status).toBe(200);
    expect(before.body).toMatchObject({
      hasActivePlaythrough: true,
      playthrough: {
        version: 5,
        currentNodeId: 'node_library_final',
        visibleNode: { id: 'node_library_final' },
        visibleChoices: [{ id: 'choice_library_final_normal' }],
      },
    });

    const rejected = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_final',
      choiceId: 'choice_library_final_true',
      expectedVersion: 5,
      idempotencyKey: 'normal_prereq_rejected_0001',
    });
    expect(rejected.status).toBe(422);
    expect(rejected.body).toMatchObject({ code: 'PREREQUISITE_NOT_MET' });
    expect(
      await dataSource
        .getRepository(PlaythroughEntity)
        .findOneByOrFail({ id: playthroughId }),
    ).toMatchObject({
      version: 5,
      status: 'active',
      currentNodeId: 'node_library_final',
    });
    expect(
      await dataSource
        .getRepository(PlaythroughChoiceLogEntity)
        .count({ where: { playthroughId } }),
    ).toBe(2);
    expect(
      await dataSource
        .getRepository(SaveSnapshotEntity)
        .count({ where: { playthroughId } }),
    ).toBe(5);

    const normal = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_final',
      choiceId: 'choice_library_final_normal',
      expectedVersion: 5,
      idempotencyKey: 'normal_ending_0001',
    });
    expect(normal.status).toBe(200);
    expect(normal.body).toMatchObject({
      version: 6,
      status: 'ended',
      endingNodeId: 'ending_library_normal',
      endingType: 'normal',
      visibleNode: { id: 'ending_library_normal', nodeType: 'ending' },
      visibleChoices: [],
    });
    expect(
      await dataSource
        .getRepository(SaveSnapshotEntity)
        .findOneByOrFail({ playthroughId, version: 6 }),
    ).toMatchObject({
      schemaVersion: 1,
      contentVersion: '2.3.0',
      status: 'ended',
      locationId: 'loc_library',
      layoutVersion: 4,
      endingNodeId: 'ending_library_normal',
    });

    const progress = await request(server)
      .get('/api/playthroughs/current/progress')
      .set('Cookie', auth.cookieHeader);
    expect(progress.status).toBe(200);
    expect(progress.body).toMatchObject({
      hasActivePlaythrough: false,
      status: 'ended',
      collectedFragmentCount: 1,
      totalFragmentCount: 5,
    });
  });

  it('rejects another user playthrough with 403 PLAYTHROUGH_FORBIDDEN and leaves state unchanged', async () => {
    const { playthroughId } = await reachEntryNode();
    const userRepository = dataSource.getRepository(UserEntity);
    await userRepository.save(
      userRepository.create({
        username: 'other_player',
        passwordHash: bcrypt.hashSync('OtherPass@2026', 10),
        displayName: '其他玩家',
      }),
    );
    const otherAuth = await login('other_player', 'OtherPass@2026');

    const forbiddenTrigger = await request(server)
      .post('/api/triggers/zone_library_notice/interact')
      .set('Cookie', otherAuth.cookieHeader)
      .set('X-CSRF-Token', otherAuth.csrfToken)
      .send({ playthroughId, expectedVersion: 3 });
    expect(forbiddenTrigger.status).toBe(403);
    expect(forbiddenTrigger.body).toMatchObject({
      code: 'PLAYTHROUGH_FORBIDDEN',
    });

    const forbiddenChoice = await request(server)
      .post('/api/playthroughs/current/choices')
      .set('Cookie', otherAuth.cookieHeader)
      .set('X-CSRF-Token', otherAuth.csrfToken)
      .send({
        playthroughId,
        nodeId: 'node_library_01',
        choiceId: 'choice_library_01_take',
        expectedVersion: 3,
        idempotencyKey: 'other_user_key_0001',
      });
    expect(forbiddenChoice.status).toBe(403);
    expect(forbiddenChoice.body).toMatchObject({
      code: 'PLAYTHROUGH_FORBIDDEN',
    });

    expect(
      await dataSource
        .getRepository(PlaythroughEntity)
        .findOneByOrFail({ id: playthroughId }),
    ).toMatchObject({
      version: 3,
      currentNodeId: 'node_library_01',
    });
    expect(
      await dataSource
        .getRepository(PlaythroughChoiceLogEntity)
        .count({ where: { playthroughId } }),
    ).toBe(0);
    expect(
      await dataSource
        .getRepository(SaveSnapshotEntity)
        .count({ where: { playthroughId } }),
    ).toBe(3);
  });

  it('rejects stale versions, illegal choices and invalid states without writing anything', async () => {
    const { auth, playthroughId } = await reachEntryNode();

    const staleVersion = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_01',
      choiceId: 'choice_library_01_take',
      expectedVersion: 1,
      idempotencyKey: 'stale_version_0001',
    });
    expect(staleVersion.status).toBe(409);
    expect(staleVersion.body).toMatchObject({ code: 'VERSION_CONFLICT' });

    const wrongNode = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_02',
      choiceId: 'choice_library_02_continue',
      expectedVersion: 3,
      idempotencyKey: 'wrong_node_0001',
    });
    expect(wrongNode.status).toBe(422);
    expect(wrongNode.body).toMatchObject({ code: 'INVALID_STATE' });

    const illegalChoice = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_01',
      choiceId: 'choice_building_bb_01_read',
      expectedVersion: 3,
      idempotencyKey: 'illegal_choice_0001',
    });
    expect(illegalChoice.status).toBe(422);
    expect(illegalChoice.body).toMatchObject({ code: 'ILLEGAL_CHOICE' });

    const unknownChoice = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_01',
      choiceId: 'choice_does_not_exist',
      expectedVersion: 3,
      idempotencyKey: 'unknown_choice_0001',
    });
    expect(unknownChoice.status).toBe(404);
    expect(unknownChoice.body).toMatchObject({ code: 'CHOICE_NOT_FOUND' });

    const sameZoneTrigger = await authenticatedPost(
      '/api/triggers/zone_library_notice/interact',
      auth,
    ).send({ expectedVersion: 3 });
    expect(sameZoneTrigger.status).toBe(200);
    expect(sameZoneTrigger.body).toMatchObject({
      version: 3,
      currentNodeId: 'node_library_01',
      visibleNode: { id: 'node_library_01' },
    });

    const unknownTrigger = await authenticatedPost(
      '/api/triggers/zone_does_not_exist/interact',
      auth,
    ).send({ expectedVersion: 3 });
    expect(unknownTrigger.status).toBe(404);
    expect(unknownTrigger.body).toMatchObject({ code: 'TRIGGER_NOT_FOUND' });

    expect(
      await dataSource
        .getRepository(PlaythroughEntity)
        .findOneByOrFail({ id: playthroughId }),
    ).toMatchObject({
      version: 3,
      currentNodeId: 'node_library_01',
      status: 'active',
    });
    expect(
      await dataSource
        .getRepository(PlaythroughChoiceLogEntity)
        .count({ where: { playthroughId } }),
    ).toBe(0);
    expect(
      await dataSource
        .getRepository(SaveSnapshotEntity)
        .count({ where: { playthroughId } }),
    ).toBe(3);
    expect(
      await dataSource
        .getRepository(PlaythroughFragmentEntity)
        .count({ where: { playthroughId } }),
    ).toBe(0);
  });

  it('rejects triggering another zone while a dialogue is already active', async () => {
    const { auth, playthroughId } = await createRoaming();
    const entered = await authenticatedPost(
      '/api/playthroughs/enter-location',
      auth,
    ).send({ locationId: 'loc_old_building', expectedVersion: 1 });
    expect(entered.status).toBe(200);

    const unknownLocation = await authenticatedPost(
      '/api/playthroughs/enter-location',
      auth,
    ).send({ locationId: 'loc_does_not_exist', expectedVersion: 2 });
    expect(unknownLocation.status).toBe(404);
    expect(unknownLocation.body).toMatchObject({ code: 'LOCATION_NOT_FOUND' });

    const unknownTrigger = await authenticatedPost(
      '/api/triggers/zone_does_not_exist/interact',
      auth,
    ).send({ expectedVersion: 2 });
    expect(unknownTrigger.status).toBe(404);
    expect(unknownTrigger.body).toMatchObject({ code: 'TRIGGER_NOT_FOUND' });

    const triggered = await authenticatedPost(
      '/api/triggers/zone_building_blackboard/interact',
      auth,
    ).send({ expectedVersion: 2 });
    expect(triggered.status).toBe(200);
    expect(triggered.body).toMatchObject({
      version: 3,
      currentNodeId: 'node_building_bb_01',
    });

    const secondZone = await authenticatedPost(
      '/api/triggers/zone_building_lockers/interact',
      auth,
    ).send({ expectedVersion: 3 });
    expect(secondZone.status).toBe(422);
    expect(secondZone.body).toMatchObject({ code: 'INVALID_STATE' });

    const leaveInDialogue = await authenticatedPost(
      '/api/playthroughs/enter-location',
      auth,
    ).send({ locationId: 'loc_rooftop', expectedVersion: 3 });
    expect(leaveInDialogue.status).toBe(422);
    expect(leaveInDialogue.body).toMatchObject({ code: 'INVALID_STATE' });

    expect(
      await dataSource
        .getRepository(PlaythroughEntity)
        .findOneByOrFail({ id: playthroughId }),
    ).toMatchObject({
      version: 3,
      currentNodeId: 'node_building_bb_01',
      currentLocationId: 'loc_old_building',
    });
    expect(
      await dataSource
        .getRepository(SaveSnapshotEntity)
        .count({ where: { playthroughId } }),
    ).toBe(3);
  });

  it('returns the fixed completed node read-only when re-entering a consumed trigger zone', async () => {
    const { auth, playthroughId } = await createRoaming();
    const version = await playTriggerChain(auth, {
      locationId: 'loc_old_building',
      zoneId: 'zone_building_blackboard',
      entryNodeId: 'node_building_bb_01',
      choices: [
        'choice_building_bb_01_read',
        'choice_building_bb_02_next',
        'choice_building_bb_03_next',
        'choice_building_bb_04_done',
      ],
      startVersion: 1,
      keyPrefix: 'completed_zone_bb',
    });
    const snapshotsBefore = await dataSource
      .getRepository(SaveSnapshotEntity)
      .count({ where: { playthroughId } });
    const logsBefore = await dataSource
      .getRepository(PlaythroughChoiceLogEntity)
      .count({ where: { playthroughId } });

    const again = await authenticatedPost(
      '/api/triggers/zone_building_blackboard/interact',
      auth,
    ).send({ expectedVersion: version });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({
      version,
      status: 'active',
      currentNodeId: null,
      endingNodeId: null,
      visibleNode: {
        id: 'node_building_bb_done',
        nodeType: 'completed',
      },
      visibleChoices: [],
      newFragmentIds: [],
    });
    expect(
      await dataSource
        .getRepository(SaveSnapshotEntity)
        .count({ where: { playthroughId } }),
    ).toBe(snapshotsBefore);
    expect(
      await dataSource
        .getRepository(PlaythroughChoiceLogEntity)
        .count({ where: { playthroughId } }),
    ).toBe(logsBefore);
  });

  it('serves the campus layout read-only for preview without creating state', async () => {
    const auth = await login();

    const unauthorized = await request(server).get('/api/locations/loc_campus/layout');
    expect(unauthorized.status).toBe(401);

    const invalidId = await request(server)
      .get('/api/locations/Bad-ID/layout')
      .set('Cookie', auth.cookieHeader);
    expect(invalidId.status).toBe(400);
    expect(invalidId.body).toMatchObject({ code: 'VALIDATION_FAILED' });

    const missing = await request(server)
      .get('/api/locations/loc_does_not_exist/layout')
      .set('Cookie', auth.cookieHeader);
    expect(missing.status).toBe(404);
    expect(missing.body).toMatchObject({ code: 'LOCATION_NOT_FOUND' });

    const layout = await request(server)
      .get('/api/locations/loc_campus/layout')
      .set('Cookie', auth.cookieHeader);
    expect(layout.status).toBe(200);
    expect(layout.body).toMatchObject({
      id: 'layout_campus_v1',
      locationId: 'loc_campus',
      layoutVersion: 1,
      schemaVersion: 1,
      triggerZones: [{ id: 'zone_campus_notice' }],
    });
    expect(
      (layout.body as { portals: { id: string; targetLocationId: string }[] }).portals.map(
        (portal) => [portal.id, portal.targetLocationId],
      ),
    ).toEqual([
      ['portal_campus_library', 'loc_library'],
      ['portal_campus_old_building', 'loc_old_building'],
      ['portal_campus_rooftop', 'loc_rooftop'],
    ]);

    const current = await request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);
    expect(current.status).toBe(200);
    expect(current.body).toMatchObject({ hasActivePlaythrough: false, playthrough: null });

    const progress = await request(server)
      .get('/api/playthroughs/current/progress')
      .set('Cookie', auth.cookieHeader);
    expect(progress.status).toBe(200);
    expect(
      (progress.body as { locations: { id: string; visited: boolean }[] }).locations.map(
        (location) => [location.id, location.visited],
      ),
    ).toEqual([
      ['loc_campus', false],
      ['loc_library', false],
      ['loc_old_building', false],
      ['loc_rooftop', false],
    ]);
    expect(
      await dataSource.getRepository(PlaythroughEntity).count(),
    ).toBe(0);
    expect(
      await dataSource.getRepository(SaveSnapshotEntity).count(),
    ).toBe(0);
  });

  it('switches between campus and an interior through portals using existing enter-location', async () => {
    const { auth, playthroughId } = await createRoaming();
    const campus = await request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);
    expect(campus.body).toMatchObject({
      playthrough: {
        version: 1,
        location: { id: 'loc_campus' },
        layout: { id: 'layout_campus_v1' },
      },
    });

    const enteredLibrary = await authenticatedPost(
      '/api/playthroughs/enter-location',
      auth,
    ).send({ locationId: 'loc_library', expectedVersion: 1 });
    expect(enteredLibrary.status).toBe(200);
    expect(enteredLibrary.body).toMatchObject({
      version: 2,
      location: { id: 'loc_library' },
      layout: {
        id: 'layout_library_v4',
        portals: [{ id: 'portal_library_exit', targetLocationId: 'loc_campus' }],
      },
    });

    const backToCampus = await authenticatedPost(
      '/api/playthroughs/enter-location',
      auth,
    ).send({ locationId: 'loc_campus', expectedVersion: 2 });
    expect(backToCampus.status).toBe(200);
    expect(backToCampus.body).toMatchObject({
      version: 3,
      location: { id: 'loc_campus' },
    });

    const snapshots = await dataSource
      .getRepository(SaveSnapshotEntity)
      .find({ where: { playthroughId }, order: { version: 'ASC' } });
    expect(snapshots.map((snapshot) => snapshot.locationId)).toEqual([
      'loc_campus',
      'loc_library',
      'loc_campus',
    ]);
  });

  it('continues a legacy save from its interior location and allows returning to campus', async () => {
    const auth = await login();
    const created = await authenticatedPost('/api/playthroughs/new', auth);
    expect(created.status).toBe(201);
    activePlaythroughId = (created.body as { playthroughId: string }).playthroughId;
    const entered = await authenticatedPost(
      '/api/playthroughs/enter-location',
      auth,
    ).send({ locationId: 'loc_old_building', expectedVersion: 1 });
    expect(entered.status).toBe(200);
    expect(entered.body).toMatchObject({ version: 2, location: { id: 'loc_old_building' } });

    const current = await request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);
    expect(current.status).toBe(200);
    expect(current.body).toMatchObject({
      hasActivePlaythrough: true,
      playthrough: {
        location: { id: 'loc_old_building' },
        layout: {
          id: 'layout_loc_old_building_v3',
          portals: [
            { id: 'portal_old_building_exit', targetLocationId: 'loc_campus' },
          ],
        },
      },
    });

    const back = await authenticatedPost(
      '/api/playthroughs/enter-location',
      auth,
    ).send({ locationId: 'loc_campus', expectedVersion: 2 });
    expect(back.status).toBe(200);
    expect(back.body).toMatchObject({ version: 3, location: { id: 'loc_campus' } });
  });

  it('rejects a legacy schemaVersion 0 snapshot on reads and writes without changing it', async () => {
    const { auth, playthroughId } = await createRoaming();
    const snapshotRepository = dataSource.getRepository(SaveSnapshotEntity);
    const snapshot = await snapshotRepository.findOneByOrFail({
      playthroughId,
      version: 1,
    });
    await snapshotRepository.update(
      { id: snapshot.id },
      { schemaVersion: 0 },
    );

    const current = await request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);
    expect(current.status).toBe(409);
    expect(current.body).toMatchObject({ code: 'SAVE_SCHEMA_UNSUPPORTED' });

    const progress = await request(server)
      .get('/api/playthroughs/current/progress')
      .set('Cookie', auth.cookieHeader);
    expect(progress.status).toBe(409);
    expect(progress.body).toMatchObject({ code: 'SAVE_SCHEMA_UNSUPPORTED' });

    const write = await authenticatedPost(
      '/api/playthroughs/enter-location',
      auth,
    ).send({ locationId: 'loc_library', expectedVersion: 1 });
    expect(write.status).toBe(409);
    expect(write.body).toMatchObject({ code: 'SAVE_SCHEMA_UNSUPPORTED' });

    expect(
      await snapshotRepository.findOneByOrFail({ id: snapshot.id }),
    ).toMatchObject({ schemaVersion: 0, version: 1 });
    expect(
      await dataSource
        .getRepository(PlaythroughEntity)
        .findOneByOrFail({ id: playthroughId }),
    ).toMatchObject({ version: 1, status: 'active', currentNodeId: null });
  });

  it('upgrades a v1 save to v2 content and keeps layout compatibility explicit', async () => {
    const v1Directory = resolve(
      process.cwd(),
      'src/database/seed/fixtures/v1-story',
    );
    await resetBusinessTables(dataSource, env);
    await seedDatabase(env, {
      database: env.DB_TEST_DATABASE,
      contentDirectory: v1Directory,
      seedDemoAccount: true,
    });

    const auth = await login();
    const created = await authenticatedPost('/api/playthroughs/new', auth);
    expect(created.status).toBe(201);
    activePlaythroughId = (created.body as { playthroughId: string })
      .playthroughId;
    const triggered = await authenticatedPost(
      '/api/triggers/zone_library_notice/interact',
      auth,
    ).send({ expectedVersion: 1 });
    expect(triggered.status).toBe(200);
    const chosen = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_01',
      choiceId: 'choice_library_01_take',
      expectedVersion: 2,
      idempotencyKey: 'v1_to_v2_step_0001',
    });
    expect(chosen.status).toBe(200);
    expect(chosen.body).toMatchObject({
      version: 3,
      currentNodeId: 'node_library_02',
      layout: { id: 'layout_library_v1', layoutVersion: 1 },
    });

    const legacyLayoutRepository = dataSource.getRepository(SceneLayoutEntity);
    const legacyBefore = await legacyLayoutRepository.findOneByOrFail({
      id: 'layout_library_v1',
    });
    expect(legacyBefore.contentVersion).toBe('1.0.0');

    // 用当前 v2.1.0 内容 seed：兼容范围内旧行保留
    await seedDatabase(env, {
      database: env.DB_TEST_DATABASE,
      seedDemoAccount: true,
    });

    const legacyLayout = await legacyLayoutRepository.findOneByOrFail({
      id: 'layout_library_v1',
    });
    expect(legacyLayout.contentVersion).toBe('1.0.0');
    expect(legacyLayout.layoutJson).toEqual(legacyBefore.layoutJson);

    const current = await request(server)
      .get('/api/playthroughs/current')
      .set('Cookie', auth.cookieHeader);
    expect(current.status).toBe(200);
    expect(current.body).toMatchObject({
      hasActivePlaythrough: true,
      playthrough: {
        version: 3,
        currentNodeId: 'node_library_02',
        location: { id: 'loc_library' },
        layout: {
          id: 'layout_library_v4',
          layoutVersion: 4,
          compatibleFromVersion: 1,
        },
        fragments: [{ id: 'frag_library_notice' }],
      },
    });

    // 继续推进一步：旧节点/选项仍在当前内容包中，v2 写路径应正常
    const next = await authenticatedPost(
      '/api/playthroughs/current/choices',
      auth,
    ).send({
      nodeId: 'node_library_02',
      choiceId: 'choice_library_02_continue',
      expectedVersion: 3,
      idempotencyKey: 'v1_to_v2_step_0002',
    });
    expect(next.status).toBe(200);
    expect(next.body).toMatchObject({
      version: 4,
      currentNodeId: 'node_library_final',
    });
    expect(
      await dataSource
        .getRepository(SaveSnapshotEntity)
        .findOneByOrFail({ playthroughId: activePlaythroughId, version: 4 }),
    ).toMatchObject({
      schemaVersion: 1,
      contentVersion: '2.3.0',
      locationId: 'loc_library',
      layoutVersion: 4,
    });
  });
});
