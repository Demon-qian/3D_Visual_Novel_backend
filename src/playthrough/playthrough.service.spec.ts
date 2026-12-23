import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';
import type { LocationWithLayout } from '../location/location.service';
import type { LocationService } from '../location/location.service';
import type { SaveService } from '../save/save.service';
import type { StoryChoiceEntity } from '../story/entities/story-choice.entity';
import { type StoryNodeEntity } from '../story/entities/story-node.entity';
import type { StoryService } from '../story/story.service';
import { DomainException } from '../common/domain.exception';
import { SchemaMigrationRegistry } from '../common/schema-migration';
import type { TransactionRunner } from '../database/transaction-runner';
import type { PlaythroughStateDto } from './dto/playthrough-response.dto';
import { type SubmitChoiceDto } from './dto/submit-choice.dto';
import { type PlaythroughChoiceLogEntity } from './entities/playthrough-choice-log.entity';
import { type PlaythroughEntity } from './entities/playthrough.entity';
import type { PlaythroughRepository } from './playthrough.repository';
import {
  PlaythroughService,
  RESPONSE_SCHEMA_MIGRATIONS,
  RESPONSE_SCHEMA_VERSION,
} from './playthrough.service';

const manifest = {
  schemaVersion: 1,
  contentVersion: '1.0.0',
  compatibleFromVersion: '1.0.0',
};

const locationData: LocationWithLayout = {
  location: { id: 'loc_library', name: '图书馆', description: null },
  layout: {
    id: 'layout_library_v1',
    locationId: 'loc_library',
    layoutVersion: 1,
    schemaVersion: 1,
    compatibleFromVersion: 1,
    spawn: { x: 0, y: 0, z: 0, yaw: 0 },
    geometry: { buildings: [], colliders: [] },
    triggerZones: [
      {
        id: 'zone_library_notice',
        bounds: { minX: -1, minY: 0, minZ: -1, maxX: 1, maxY: 2, maxZ: 1 },
        prompt: '查看公告栏',
        entryNodeId: 'node_library_01',
        completedNodeId: 'node_library_done',
      },
    ],
    portals: [],
  },
};

function makeNode(overrides: Partial<StoryNodeEntity> = {}): StoryNodeEntity {
  return {
    id: 'node_library_01',
    locationId: 'loc_library',
    nodeType: 'story',
    endingType: null,
    speaker: null,
    text: '节点文本',
    rewardFragmentId: null,
    contentVersion: '1.0.0',
    createdAt: new Date(),
    updatedAt: new Date(),
    location: null,
    rewardFragment: null,
    ...overrides,
  };
}

function makeChoice(overrides: Partial<StoryChoiceEntity> = {}): StoryChoiceEntity {
  return {
    id: 'choice_library_01_take',
    nodeId: 'node_library_01',
    text: '取下纸条',
    nextNodeId: 'node_library_02',
    sortOrder: 0,
    prerequisiteJson: null,
    contentVersion: '1.0.0',
    createdAt: new Date(),
    updatedAt: new Date(),
    node: null as never,
    nextNode: null,
    ...overrides,
  };
}

function makePlaythrough(
  overrides: Partial<PlaythroughEntity> = {},
): PlaythroughEntity {
  return {
    id: '1',
    userId: 'u1',
    status: 'active',
    currentLocationId: 'loc_library',
    currentNodeId: null,
    endingNodeId: null,
    version: 1,
    activeSlot: 1,
    endedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    user: null as never,
    currentLocation: null as never,
    currentNode: null,
    endingNode: null,
    ...overrides,
  };
}

function hashRequest(dto: SubmitChoiceDto): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        playthroughId: dto.playthroughId,
        nodeId: dto.nodeId,
        choiceId: dto.choiceId,
        expectedVersion: dto.expectedVersion,
      }),
    )
    .digest('hex');
}

async function expectDomainError(
  promise: Promise<unknown>,
  code: string,
  status: number,
): Promise<void> {
  try {
    await promise;
    throw new Error(`expected DomainException ${code}`);
  } catch (error) {
    expect(error).toBeInstanceOf(DomainException);
    expect((error as DomainException).code).toBe(code);
    expect((error as DomainException).getStatus()).toBe(status);
  }
}

function createHarness() {
  const repository = {
    findActiveByUserId: jest.fn(),
    findLatestByUserId: jest.fn(),
    findCurrentByUserId: jest.fn(),
    findActiveByUserIdForUpdate: jest.fn(),
    findByIdForUpdate: jest.fn(),
    findById: jest.fn(),
    insert: jest.fn(),
    save: jest.fn(),
    findConsumedNodeIds: jest.fn(),
    existsChoiceLogForNode: jest.fn(),
    findChoiceLogByUserAndKey: jest.fn(),
    insertChoiceLog: jest.fn(),
    findFragmentIds: jest.fn(),
    addFragmentIfAbsent: jest.fn(),
  };
  const storyService = {
    getManifest: jest.fn(),
    findNode: jest.fn(),
    findChoice: jest.fn(),
    getVisibleChoices: jest.fn(),
    getFragments: jest.fn(),
    listFragments: jest.fn(),
    evaluatePrerequisite: jest.fn(),
    toNodeView: jest.fn((node: StoryNodeEntity) => ({
      id: node.id,
      nodeType: node.nodeType,
      endingType: node.endingType,
      speaker: node.speaker,
      text: node.text,
    })),
  };
  const locationService = {
    getFirstLocationWithLayout: jest.fn(),
    getLocationWithCurrentLayout: jest.fn(),
    listLocationsWithLayout: jest.fn(),
    assertSnapshotLayoutCompatible: jest.fn(),
  };
  const saveService = {
    createCheckpoint: jest.fn(),
    getLatest: jest.fn(),
    assertSnapshotCompatible: jest.fn(),
    assertSnapshotMatchesState: jest.fn(),
    getVisitedLocationIds: jest.fn(),
  };
  const transactionRunner = {
    run: jest.fn((work: (manager: EntityManager) => Promise<unknown>) =>
      work({} as EntityManager),
    ),
    runReadOnly: jest.fn((work: (manager: EntityManager) => Promise<unknown>) =>
      work({} as EntityManager),
    ),
  };

  repository.save.mockImplementation((entity: PlaythroughEntity) =>
    Promise.resolve(entity),
  );
  repository.findLatestByUserId.mockResolvedValue(null);
  repository.findCurrentByUserId.mockResolvedValue(null);
  repository.findByIdForUpdate.mockResolvedValue(null);
  repository.insert.mockImplementation(
    (_manager: EntityManager, input: Partial<PlaythroughEntity>) =>
      Promise.resolve(makePlaythrough({ ...input, id: '1' })),
  );
  repository.findConsumedNodeIds.mockResolvedValue([]);
  repository.findFragmentIds.mockResolvedValue([]);
  repository.existsChoiceLogForNode.mockResolvedValue(false);
  repository.findChoiceLogByUserAndKey.mockResolvedValue(null);
  repository.addFragmentIfAbsent.mockResolvedValue(true);
  repository.insertChoiceLog.mockResolvedValue({});
  storyService.getManifest.mockResolvedValue(manifest);
  storyService.getVisibleChoices.mockResolvedValue([]);
  storyService.getFragments.mockImplementation((ids: string[]) =>
    Promise.resolve(
      ids.map((id, index) => ({
        id,
        name: `碎片${index}`,
        description: null,
        sortOrder: index,
      })),
    ),
  );
  storyService.evaluatePrerequisite.mockReturnValue(true);
  storyService.listFragments.mockResolvedValue([
    { id: 'frag_a', name: '碎片 A', description: null, sortOrder: 1 },
    { id: 'frag_b', name: '碎片 B', description: null, sortOrder: 2 },
  ]);
  locationService.listLocationsWithLayout.mockResolvedValue([locationData]);
  saveService.getVisitedLocationIds.mockResolvedValue([]);
  locationService.getFirstLocationWithLayout.mockResolvedValue(locationData);
  locationService.getLocationWithCurrentLayout.mockResolvedValue(locationData);
  saveService.createCheckpoint.mockResolvedValue({});
  saveService.getLatest.mockResolvedValue({});

  const service = new PlaythroughService(
    repository as unknown as PlaythroughRepository,
    storyService as unknown as StoryService,
    locationService as unknown as LocationService,
    saveService as unknown as SaveService,
    transactionRunner as unknown as TransactionRunner,
  );
  return {
    service,
    repository,
    storyService,
    locationService,
    saveService,
    transactionRunner,
  };
}

describe('PlaythroughService', () => {
  describe('createNew', () => {
    it('rejects when an active playthrough already exists (409)', async () => {
      const { service, repository, saveService } = createHarness();
      repository.findActiveByUserId.mockResolvedValue(makePlaythrough());

      await expectDomainError(
        service.createNew('u1'),
        'ACTIVE_PLAYTHROUGH_EXISTS',
        409,
      );
      expect(saveService.createCheckpoint).not.toHaveBeenCalled();
    });

    it('creates version 1 playthrough at first location with initial checkpoint', async () => {
      const { service, repository, saveService, locationService } =
        createHarness();
      repository.findActiveByUserId.mockResolvedValue(null);

      const result = await service.createNew('u1');

      expect(repository.insert).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          userId: 'u1',
          status: 'active',
          currentLocationId: 'loc_library',
          currentNodeId: null,
          endingNodeId: null,
          version: 1,
        }),
      );
      expect(locationService.getFirstLocationWithLayout).toHaveBeenCalled();
      expect(saveService.createCheckpoint).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          consumedNodeIds: [],
          fragmentIds: [],
          manifest,
          layoutVersion: 1,
        }),
      );
      expect(result).toMatchObject({
        playthroughId: '1',
        status: 'active',
        version: 1,
        currentNodeId: null,
        visibleNode: null,
        visibleChoices: [],
        fragments: [],
        newFragmentIds: [],
      });
    });
  });

  describe('enterLocation', () => {
    it('rejects ownership mismatch with 403 before changing state', async () => {
      const { service, repository, saveService } = createHarness();
      repository.findByIdForUpdate.mockResolvedValue(
        makePlaythrough({ userId: 'other-user' }),
      );

      await expectDomainError(
        service.enterLocation('u1', {
          playthroughId: '1',
          locationId: 'loc_library',
          expectedVersion: 1,
        }),
        'PLAYTHROUGH_FORBIDDEN',
        403,
      );
      expect(repository.save).not.toHaveBeenCalled();
      expect(saveService.createCheckpoint).not.toHaveBeenCalled();
    });

    it('rejects stale expectedVersion with 409 VERSION_CONFLICT', async () => {
      const { service, repository, saveService } = createHarness();
      repository.findByIdForUpdate.mockResolvedValue(
        makePlaythrough({ version: 2 }),
      );

      await expectDomainError(
        service.enterLocation('u1', {
          playthroughId: '1',
          locationId: 'loc_library',
          expectedVersion: 1,
        }),
        'VERSION_CONFLICT',
        409,
      );
      expect(repository.save).not.toHaveBeenCalled();
      expect(saveService.createCheckpoint).not.toHaveBeenCalled();
    });

    it('returns current state without version bump when already roaming at location', async () => {
      const { service, repository, saveService } = createHarness();
      const playthrough = makePlaythrough({ version: 1 });
      repository.findByIdForUpdate.mockResolvedValue(playthrough);

      const result = await service.enterLocation('u1', {
        playthroughId: '1',
        locationId: 'loc_library',
        expectedVersion: 1,
      });

      expect(result.version).toBe(1);
      expect(repository.save).not.toHaveBeenCalled();
      expect(saveService.createCheckpoint).not.toHaveBeenCalled();
    });
  });

  describe('interactTrigger', () => {
    it('returns completed node without state/version/snapshot changes for consumed zone', async () => {
      const { service, repository, storyService, saveService } =
        createHarness();
      const playthrough = makePlaythrough({ version: 2 });
      const completedNode = makeNode({
        id: 'node_library_done',
        nodeType: 'completed',
        text: '公告栏已经查看过了',
      });
      repository.findByIdForUpdate.mockResolvedValue(playthrough);
      repository.existsChoiceLogForNode.mockResolvedValue(true);
      storyService.findNode.mockImplementation((id: string) =>
        Promise.resolve(id === 'node_library_done' ? completedNode : null),
      );

      const result = await service.interactTrigger(
        'u1',
        'zone_library_notice',
        { playthroughId: '1', expectedVersion: 2 },
      );

      expect(result.version).toBe(2);
      expect(result.visibleNode?.id).toBe('node_library_done');
      expect(repository.save).not.toHaveBeenCalled();
      expect(repository.insertChoiceLog).not.toHaveBeenCalled();
      expect(saveService.createCheckpoint).not.toHaveBeenCalled();
    });

    it('enters entry node in roaming state, awards fragment, bumps version and writes checkpoint', async () => {
      const { service, repository, storyService, saveService } =
        createHarness();
      const playthrough = makePlaythrough({ version: 1 });
      const entryNode = makeNode({
        id: 'node_library_01',
        rewardFragmentId: 'frag_library_notice',
      });
      repository.findByIdForUpdate.mockResolvedValue(playthrough);
      storyService.findNode.mockImplementation((id: string) =>
        Promise.resolve(id === 'node_library_01' ? entryNode : null),
      );
      repository.addFragmentIfAbsent.mockResolvedValue(true);

      const result = await service.interactTrigger(
        'u1',
        'zone_library_notice',
        { playthroughId: '1', expectedVersion: 1 },
      );

      expect(playthrough.version).toBe(2);
      expect(playthrough.currentNodeId).toBe('node_library_01');
      expect(result.version).toBe(2);
      expect(result.visibleNode?.id).toBe('node_library_01');
      expect(result.newFragmentIds).toEqual(['frag_library_notice']);
      expect(repository.addFragmentIfAbsent).toHaveBeenCalledWith(
        expect.anything(),
        '1',
        'frag_library_notice',
        'node_library_01',
      );
      expect(saveService.createCheckpoint).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          fragmentIds: ['frag_library_notice'],
          layoutVersion: locationData.layout.layoutVersion,
        }),
      );
    });
  });

  describe('submitChoice', () => {
    const dto: SubmitChoiceDto = {
      playthroughId: '1',
      nodeId: 'node_library_01',
      choiceId: 'choice_library_01_take',
      expectedVersion: 2,
      idempotencyKey: 'key-0001',
    };

    function makeLog(result: Record<string, unknown>, overrides: Partial<PlaythroughChoiceLogEntity> = {}): PlaythroughChoiceLogEntity {
      return {
        id: '10',
        userId: 'u1',
        playthroughId: '1',
        idempotencyKey: dto.idempotencyKey,
        requestHash: hashRequest(dto),
        nodeId: dto.nodeId,
        choiceId: dto.choiceId,
        nextNodeId: 'node_library_02',
        resultVersion: 3,
        responseSchemaVersion: 1,
        resultJson: result,
        createdAt: new Date(),
        user: null as never,
        playthrough: null as never,
        node: null as never,
        choice: null as never,
        nextNode: null,
        ...overrides,
      };
    }

    it('replays stored result for same key and same request inside the locked context', async () => {
      const { service, repository, transactionRunner } = createHarness();
      const storedResult = { playthroughId: '1', version: 3 } as Record<
        string,
        unknown
      >;
      repository.findByIdForUpdate.mockResolvedValue(
        makePlaythrough({ version: 3 }),
      );
      repository.findChoiceLogByUserAndKey.mockResolvedValue(
        makeLog(storedResult),
      );

      const result = await service.submitChoice('u1', dto);

      expect(result).toBe(storedResult);
      expect(transactionRunner.run).toHaveBeenCalledTimes(1);
      expect(repository.findByIdForUpdate).toHaveBeenCalled();
    });

    it('ships an empty default response migration registry (strict rejection closure)', () => {
      expect(RESPONSE_SCHEMA_VERSION).toBe(1);
      expect(RESPONSE_SCHEMA_MIGRATIONS.supportedVersions()).toEqual([]);
    });

    it('rejects a legacy responseSchemaVersion when no response migration is registered', async () => {
      const { service, repository } = createHarness();
      repository.findByIdForUpdate.mockResolvedValue(
        makePlaythrough({ version: 3 }),
      );
      repository.findChoiceLogByUserAndKey.mockResolvedValue(
        makeLog({ version: 2 }, { responseSchemaVersion: 0 }),
      );

      await expectDomainError(
        service.submitChoice('u1', dto),
        'IDEMPOTENCY_RESPONSE_UNSUPPORTED',
        409,
      );
    });

    it.each([
      ['returns undefined', () => undefined],
      ['returns a malformed object', () => ({ playthroughId: '1' })],
      ['throws', () => {
        throw new Error('boom');
      }],
    ])('maps a response migration that %s to 409 IDEMPOTENCY_RESPONSE_UNSUPPORTED', async (_name, migrate) => {
      const migrations = new SchemaMigrationRegistry<
        Record<string, unknown>,
        PlaythroughStateDto
      >(RESPONSE_SCHEMA_VERSION).register(
        0,
        migrate as unknown as (old: Record<string, unknown>) => PlaythroughStateDto,
      );
      const { repository, storyService, locationService, saveService, transactionRunner } =
        createHarness();
      const service = new PlaythroughService(
        repository as unknown as PlaythroughRepository,
        storyService as unknown as StoryService,
        locationService as unknown as LocationService,
        saveService as unknown as SaveService,
        transactionRunner as unknown as TransactionRunner,
        migrations,
      );
      repository.findByIdForUpdate.mockResolvedValue(
        makePlaythrough({ version: 3 }),
      );
      repository.findChoiceLogByUserAndKey.mockResolvedValue(
        makeLog({ legacy: true }, { responseSchemaVersion: 0 }),
      );

      await expectDomainError(
        service.submitChoice('u1', dto),
        'IDEMPOTENCY_RESPONSE_UNSUPPORTED',
        409,
      );
    });

    it('replays a legacy response through a registered response migration', async () => {
      const legacyResult = { legacy: true };
      const migrated = {
        playthroughId: '1',
        status: 'active',
        version: 3,
        migrated: true,
      } as unknown as PlaythroughStateDto;
      const migrations = new SchemaMigrationRegistry<
        Record<string, unknown>,
        PlaythroughStateDto
      >(RESPONSE_SCHEMA_VERSION).register(0, (old) => {
        expect(old).toBe(legacyResult);
        return migrated;
      });
      const { repository, storyService, locationService, saveService, transactionRunner } =
        createHarness();
      const service = new PlaythroughService(
        repository as unknown as PlaythroughRepository,
        storyService as unknown as StoryService,
        locationService as unknown as LocationService,
        saveService as unknown as SaveService,
        transactionRunner as unknown as TransactionRunner,
        migrations,
      );
      repository.findByIdForUpdate.mockResolvedValue(
        makePlaythrough({ version: 3 }),
      );
      repository.findChoiceLogByUserAndKey.mockResolvedValue(
        makeLog(legacyResult, { responseSchemaVersion: 0 }),
      );

      await expect(service.submitChoice('u1', dto)).resolves.toBe(migrated);
    });

    it('rejects same idempotency key with different request body (409)', async () => {
      const { service, repository } = createHarness();
      repository.findByIdForUpdate.mockResolvedValue(
        makePlaythrough({ version: 3 }),
      );
      repository.findChoiceLogByUserAndKey.mockResolvedValue(
        makeLog({ version: 3 }),
      );

      await expectDomainError(
        service.submitChoice('u1', { ...dto, choiceId: 'choice_library_01_leave' }),
        'IDEMPOTENCY_CONFLICT',
        409,
      );
    });

    it('rejects stale expectedVersion with 409 VERSION_CONFLICT', async () => {
      const { service, repository, saveService } = createHarness();
      repository.findActiveByUserId.mockResolvedValue(
        makePlaythrough({ version: 3 }),
      );
      repository.findByIdForUpdate.mockResolvedValue(
        makePlaythrough({ version: 3 }),
      );

      await expectDomainError(
        service.submitChoice('u1', dto),
        'VERSION_CONFLICT',
        409,
      );
      expect(repository.insertChoiceLog).not.toHaveBeenCalled();
      expect(saveService.createCheckpoint).not.toHaveBeenCalled();
    });

    it('rejects unmet prerequisite with 422 PREREQUISITE_NOT_MET', async () => {
      const { service, repository, storyService } = createHarness();
      const playthrough = makePlaythrough({
        version: 2,
        currentNodeId: 'node_library_01',
      });
      repository.findActiveByUserId.mockResolvedValue(playthrough);
      repository.findByIdForUpdate.mockResolvedValue(playthrough);
      storyService.findNode.mockResolvedValue(makeNode());
      storyService.findChoice.mockResolvedValue(
        makeChoice({
          prerequisiteJson: { type: 'fragment_count', op: 'gte', value: 1 },
        }),
      );
      storyService.evaluatePrerequisite.mockReturnValue(false);

      await expectDomainError(
        service.submitChoice('u1', dto),
        'PREREQUISITE_NOT_MET',
        422,
      );
      expect(storyService.evaluatePrerequisite).toHaveBeenCalledWith(
        { type: 'fragment_count', op: 'gte', value: 1 },
        0,
      );
      expect(repository.insertChoiceLog).not.toHaveBeenCalled();
    });

    it('rejects choice that does not belong to current node (422 ILLEGAL_CHOICE)', async () => {
      const { service, repository, storyService } = createHarness();
      const playthrough = makePlaythrough({
        version: 2,
        currentNodeId: 'node_library_01',
      });
      repository.findActiveByUserId.mockResolvedValue(playthrough);
      repository.findByIdForUpdate.mockResolvedValue(playthrough);
      storyService.findNode.mockResolvedValue(makeNode());
      storyService.findChoice.mockResolvedValue(
        makeChoice({ nodeId: 'node_library_final' }),
      );

      await expectDomainError(
        service.submitChoice('u1', dto),
        'ILLEGAL_CHOICE',
        422,
      );
    });

    it('advances node, awards fragment, writes choice log and checkpoint in one transaction', async () => {
      const { service, repository, storyService, saveService, locationService } =
        createHarness();
      const playthrough = makePlaythrough({
        version: 2,
        currentNodeId: 'node_library_01',
      });
      const nextNode = makeNode({
        id: 'node_library_02',
        text: '你取下旧纸条',
        rewardFragmentId: 'frag_library_notice',
      });
      repository.findActiveByUserId.mockResolvedValue(playthrough);
      repository.findByIdForUpdate.mockResolvedValue(playthrough);
      storyService.findNode.mockImplementation((id: string) =>
        Promise.resolve(id === 'node_library_02' ? nextNode : makeNode()),
      );
      storyService.findChoice.mockResolvedValue(makeChoice());
      repository.addFragmentIfAbsent.mockResolvedValue(true);
      repository.findConsumedNodeIds.mockResolvedValue([]);

      const result = await service.submitChoice('u1', dto);

      expect(playthrough.version).toBe(3);
      expect(playthrough.currentNodeId).toBe('node_library_02');
      expect(result.version).toBe(3);
      expect(result.visibleNode?.id).toBe('node_library_02');
      expect(result.newFragmentIds).toEqual(['frag_library_notice']);
      expect(result.fragments.map((fragment) => fragment.id)).toEqual([
        'frag_library_notice',
      ]);
      expect(repository.insertChoiceLog).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          userId: 'u1',
          playthroughId: '1',
          idempotencyKey: dto.idempotencyKey,
          requestHash: hashRequest(dto),
          nodeId: 'node_library_01',
          choiceId: 'choice_library_01_take',
          nextNodeId: 'node_library_02',
          resultVersion: 3,
          responseSchemaVersion: 1,
        }),
      );
      const logCall = repository.insertChoiceLog.mock.calls[0] as [
        unknown,
        { resultJson: Record<string, unknown> },
      ];
      expect(logCall[1].resultJson).toMatchObject({
        playthroughId: '1',
        version: 3,
        visibleNode: { id: 'node_library_02' },
        newFragmentIds: ['frag_library_notice'],
      });
      expect(locationService.getLocationWithCurrentLayout).toHaveBeenCalled();
      expect(saveService.createCheckpoint).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          playthrough,
          consumedNodeIds: ['node_library_01'],
          fragmentIds: ['frag_library_notice'],
          layoutVersion: 1,
          manifest,
        }),
      );
      expect(transactionRunnerRunOrder(saveService, repository)).toBe(true);
    });

    function transactionRunnerRunOrder(
      saveService: { createCheckpoint: jest.Mock },
      repository: { insertChoiceLog: jest.Mock },
    ): boolean {
      // 事务内先占幂等日志再写 checkpoint，二者均在同一个 transaction callback 中。
      const logCalls = repository.insertChoiceLog.mock.invocationCallOrder;
      const checkpointCalls = saveService.createCheckpoint.mock.invocationCallOrder;
      const firstLog = logCalls[0] ?? Number.MAX_SAFE_INTEGER;
      const firstCheckpoint = checkpointCalls[0] ?? Number.MAX_SAFE_INTEGER;
      return firstLog < firstCheckpoint;
    }
  });

  describe('getProgress', () => {
    it('returns an empty collection skeleton when the player has no playthrough', async () => {
      const { service, repository, saveService } = createHarness();
      repository.findCurrentByUserId.mockResolvedValue(null);

      const progress = await service.getProgress('u1');

      expect(progress).toMatchObject({
        hasActivePlaythrough: false,
        playthroughId: null,
        status: null,
        currentLocationId: null,
        collectedFragmentCount: 0,
        totalFragmentCount: 2,
      });
      expect(progress.fragments.map((fragment) => fragment.collected)).toEqual([
        false,
        false,
      ]);
      expect(progress.locations[0]).toMatchObject({
        id: 'loc_library',
        visited: false,
        completedZones: 0,
        totalZones: 1,
      });
      expect(saveService.getLatest).not.toHaveBeenCalled();
    });

    it('marks collected fragments, completed zones and visited locations', async () => {
      const { service, repository, storyService, locationService, saveService } =
        createHarness();
      const playthrough = makePlaythrough({ id: '7', version: 4 });
      repository.findCurrentByUserId.mockResolvedValue(playthrough);
      repository.findConsumedNodeIds.mockResolvedValue(['node_library_01']);
      repository.findFragmentIds.mockResolvedValue(['frag_a']);
      saveService.getLatest.mockResolvedValue({
        id: '4',
        playthroughId: '7',
        version: 4,
        schemaVersion: 1,
        contentVersion: '2.1.0',
        status: 'active',
        locationId: 'loc_library',
        layoutVersion: 3,
        currentNodeId: null,
        endingNodeId: null,
        snapshotJson: {},
      });
      saveService.getVisitedLocationIds.mockResolvedValue(['loc_old_building']);
      locationService.listLocationsWithLayout.mockResolvedValue([
        locationData,
        {
          location: {
            id: 'loc_old_building',
            name: '旧教学楼',
            description: null,
          },
          layout: {
            ...locationData.layout,
            id: 'layout_loc_old_building_v2',
            locationId: 'loc_old_building',
            layoutVersion: 2,
            triggerZones: [],
          },
        },
      ]);

      const progress = await service.getProgress('u1');

      expect(progress).toMatchObject({
        hasActivePlaythrough: true,
        playthroughId: '7',
        status: 'active',
        currentLocationId: 'loc_library',
        collectedFragmentCount: 1,
        totalFragmentCount: 2,
      });
      expect(
        progress.fragments.map((fragment) => [fragment.id, fragment.collected]),
      ).toEqual([
        ['frag_a', true],
        ['frag_b', false],
      ]);
      expect(progress.locations).toEqual([
        expect.objectContaining({
          id: 'loc_library',
          visited: true,
          completedZones: 1,
          totalZones: 1,
          zones: [
            expect.objectContaining({
              id: 'zone_library_notice',
              completed: true,
            }),
          ],
        }),
        expect.objectContaining({
          id: 'loc_old_building',
          visited: true,
          completedZones: 0,
          totalZones: 0,
        }),
      ]);
      expect(storyService.listFragments).toHaveBeenCalledTimes(1);
      expect(repository.findFragmentIds).toHaveBeenCalledWith(
        '7',
        expect.anything(),
      );
    });

    it('reports only the current location as visited when no other checkpoint mentions a location', async () => {
      const { service, repository, saveService } = createHarness();
      const ended = makePlaythrough({
        status: 'ended',
        endingNodeId: 'ending_library_normal',
        version: 8,
      });
      repository.findCurrentByUserId.mockResolvedValue(ended);
      saveService.getLatest.mockResolvedValue({
        id: '8',
        playthroughId: '1',
        version: 8,
        schemaVersion: 1,
        contentVersion: '2.1.0',
        status: 'ended',
        locationId: 'loc_library',
        layoutVersion: 3,
        currentNodeId: null,
        endingNodeId: 'ending_library_normal',
        snapshotJson: {},
      });
      const progress = await service.getProgress('u1');

      expect(progress).toMatchObject({
        hasActivePlaythrough: false,
        status: 'ended',
      });
      expect(progress.locations[0]).toMatchObject({
        id: 'loc_library',
        visited: true,
      });
    });
  });

  describe('getCurrent', () => {
    it('returns no active playthrough without touching checkpoint', async () => {
      const { service, repository, saveService } = createHarness();
      repository.findCurrentByUserId.mockResolvedValue(null);

      await expect(service.getCurrent('u1')).resolves.toEqual({
        hasActivePlaythrough: false,
        playthrough: null,
      });
      expect(saveService.getLatest).not.toHaveBeenCalled();
    });

    it('restores the latest ended playthrough when no active playthrough exists', async () => {
      const { service, repository, storyService, saveService } =
        createHarness();
      const ended = makePlaythrough({
        status: 'ended',
        currentNodeId: null,
        endingNodeId: 'ending_library_true',
        version: 5,
        endedAt: new Date(),
      });
      const endingNode = makeNode({
        id: 'ending_library_true',
        nodeType: 'ending',
        endingType: 'true',
        text: '真结局',
      });
      repository.findCurrentByUserId.mockResolvedValue(ended);
      saveService.getLatest.mockResolvedValue({
        id: '5',
        playthroughId: '1',
        version: 5,
        schemaVersion: 1,
        contentVersion: '1.0.0',
        status: 'ended',
        locationId: 'loc_library',
        layoutVersion: 1,
        currentNodeId: null,
        endingNodeId: 'ending_library_true',
        snapshotJson: {},
      });
      storyService.findNode.mockResolvedValue(endingNode);

      const result = await service.getCurrent('u1');

      expect(result.hasActivePlaythrough).toBe(false);
      expect(result.playthrough).toMatchObject({
        status: 'ended',
        version: 5,
        endingNodeId: 'ending_library_true',
        endingType: 'true',
        visibleNode: { id: 'ending_library_true', nodeType: 'ending' },
        visibleChoices: [],
      });
      expect(storyService.getVisibleChoices).toHaveBeenCalledWith(
        'ending_library_true',
        0,
        expect.anything(),
      );
    });

    it('rejects missing checkpoint with 500 DATA_INTEGRITY_ERROR', async () => {
      const { service, repository, saveService } = createHarness();
      repository.findCurrentByUserId.mockResolvedValue(makePlaythrough());
      saveService.getLatest.mockResolvedValue(null);

      await expectDomainError(
        service.getCurrent('u1'),
        'DATA_INTEGRITY_ERROR',
        500,
      );
    });
  });
});
