import { createHash } from 'node:crypto';
import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import {
  isDuplicateEntryError,
  isRetryableTransactionError,
} from '../common/database-error';
import { DomainException } from '../common/domain.exception';
import { SchemaMigrationRegistry } from '../common/schema-migration';
import { TransactionRunner } from '../database/transaction-runner';
import { LocationService } from '../location/location.service';
import { SaveService } from '../save/save.service';
import { SaveSnapshotEntity } from '../save/entities/save-snapshot.entity';
import type { StoryManifest } from '../story/content/manifest';
import type { EndingType } from '../story/entities/story-node.entity';
import { StoryNodeEntity } from '../story/entities/story-node.entity';
import { StoryService } from '../story/story.service';
import { EnterLocationDto } from './dto/enter-location.dto';
import { InteractTriggerDto } from './dto/interact-trigger.dto';
import {
  CurrentPlaythroughResponseDto,
  PlaythroughStateDto,
} from './dto/playthrough-response.dto';
import {
  PlaythroughProgressDto,
  ProgressFragmentDto,
  ProgressLocationDto,
} from './dto/progress-response.dto';
import { SubmitChoiceDto } from './dto/submit-choice.dto';
import { PlaythroughChoiceLogEntity } from './entities/playthrough-choice-log.entity';
import { PlaythroughEntity } from './entities/playthrough.entity';
import { PlaythroughRepository } from './playthrough.repository';

export const RESPONSE_SCHEMA_VERSION = 1;

/**
 * 幂等日志响应结构迁移注册表：仅当注册了旧 response_schema_version -> 当前的
 * 显式响应迁移函数时才允许重放旧结构；当前没有旧响应需要迁移，默认空表即拒绝。
 */
export const RESPONSE_SCHEMA_MIGRATIONS = new SchemaMigrationRegistry<
  Record<string, unknown>,
  PlaythroughStateDto
>(RESPONSE_SCHEMA_VERSION);

interface BuildStateOptions {
  fragmentIds: readonly string[];
  visibleNodeOverride?: StoryNodeEntity;
  newFragmentIds?: string[];
}

interface WritableCheckpoint {
  consumedNodeIds: string[];
  fragmentIds: string[];
  manifest: StoryManifest;
  snapshot: SaveSnapshotEntity;
}

@Injectable()
export class PlaythroughService {
  constructor(
    private readonly repository: PlaythroughRepository,
    private readonly storyService: StoryService,
    private readonly locationService: LocationService,
    private readonly saveService: SaveService,
    private readonly transactionRunner: TransactionRunner,
    @Optional()
    private readonly responseMigrations: SchemaMigrationRegistry<
      Record<string, unknown>,
      PlaythroughStateDto
    > = RESPONSE_SCHEMA_MIGRATIONS,
  ) {}

  async createNew(userId: string): Promise<PlaythroughStateDto> {
    try {
      return await this.transactionRunner.run(async (manager) => {
        const existing = await this.repository.findActiveByUserId(
          userId,
          manager,
        );
        if (existing) {
          throw new DomainException(
            HttpStatus.CONFLICT,
            'ACTIVE_PLAYTHROUGH_EXISTS',
            '已有进行中的游戏，请继续游戏',
          );
        }
        const locationData =
          await this.locationService.getFirstLocationWithLayout(manager);
        if (!locationData) {
          throw new DomainException(
            HttpStatus.INTERNAL_SERVER_ERROR,
            'DATA_INTEGRITY_ERROR',
            '缺少初始地点内容',
          );
        }
        const manifest = await this.storyService.getManifest();
        const created = await this.repository.insert(manager, {
          userId,
          status: 'active',
          currentLocationId: locationData.location.id,
          currentNodeId: null,
          endingNodeId: null,
          version: 1,
        });
        await this.saveService.createCheckpoint(manager, {
          playthrough: created,
          consumedNodeIds: [],
          fragmentIds: [],
          manifest,
          layoutVersion: locationData.layout.layoutVersion,
        });
        return this.buildState(created, { fragmentIds: [] }, manager);
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        throw new DomainException(
          HttpStatus.CONFLICT,
          'ACTIVE_PLAYTHROUGH_EXISTS',
          '已有进行中的游戏，请继续游戏',
        );
      }
      throw error;
    }
  }

  async getCurrent(userId: string): Promise<CurrentPlaythroughResponseDto> {
    return this.transactionRunner.runReadOnly(async (manager) => {
      const playthrough = await this.repository.findCurrentByUserId(
        userId,
        manager,
      );
      if (!playthrough) {
        return { hasActivePlaythrough: false, playthrough: null };
      }
      this.assertOwnership(playthrough, userId);
      const checkpoint = await this.assertWritableCheckpoint(
        playthrough,
        manager,
      );
      const state = await this.buildState(
        playthrough,
        { fragmentIds: checkpoint.fragmentIds },
        manager,
      );
      return {
        hasActivePlaythrough: playthrough.status === 'active',
        playthrough: state,
      };
    });
  }

  /**
   * 探索进度与碎片图鉴：基于当前（active 优先，否则最近 ended）存档的事实源
   * （playthrough / playthrough_fragment / playthrough_choice_log）与 checkpoint 校验，
   * 不修改任何状态。无存档时返回全未收集/未到访的图鉴骨架。
   */
  async getProgress(userId: string): Promise<PlaythroughProgressDto> {
    return this.transactionRunner.runReadOnly(async (manager) => {
      const playthrough = await this.repository.findCurrentByUserId(
        userId,
        manager,
      );
      const fragments = await this.storyService.listFragments(manager);
      const locations =
        await this.locationService.listLocationsWithLayout(manager);
      if (!playthrough) {
        return {
          hasActivePlaythrough: false,
          playthroughId: null,
          status: null,
          currentLocationId: null,
          collectedFragmentCount: 0,
          totalFragmentCount: fragments.length,
          fragments: fragments.map((fragment) => ({
            ...fragment,
            collected: false,
          })),
          locations: locations.map((entry) => ({
            ...entry.location,
            visited: false,
            completedZones: 0,
            totalZones: entry.layout.triggerZones.length,
            zones: entry.layout.triggerZones.map((zone) => ({
              id: zone.id,
              prompt: zone.prompt,
              entryNodeId: zone.entryNodeId,
              completedNodeId: zone.completedNodeId,
              completed: false,
            })),
          })),
        };
      }
      this.assertOwnership(playthrough, userId);
      const checkpoint = await this.assertWritableCheckpoint(
        playthrough,
        manager,
      );
      const collectedFragmentIds = new Set(checkpoint.fragmentIds);
      const consumedNodeIds = new Set(checkpoint.consumedNodeIds);
      const visitedLocationIds = new Set(
        await this.saveService.getVisitedLocationIds(playthrough.id, manager),
      );
      visitedLocationIds.add(playthrough.currentLocationId);
      const progressFragments: ProgressFragmentDto[] = fragments.map(
        (fragment) => ({
          ...fragment,
          collected: collectedFragmentIds.has(fragment.id),
        }),
      );
      const progressLocations: ProgressLocationDto[] = locations.map(
        (entry) => {
          const zones = entry.layout.triggerZones.map((zone) => ({
            id: zone.id,
            prompt: zone.prompt,
            entryNodeId: zone.entryNodeId,
            completedNodeId: zone.completedNodeId,
            completed: consumedNodeIds.has(zone.entryNodeId),
          }));
          return {
            ...entry.location,
            visited: visitedLocationIds.has(entry.location.id),
            completedZones: zones.filter((zone) => zone.completed).length,
            totalZones: zones.length,
            zones,
          };
        },
      );
      return {
        hasActivePlaythrough: playthrough.status === 'active',
        playthroughId: playthrough.id,
        status: playthrough.status,
        currentLocationId: playthrough.currentLocationId,
        collectedFragmentCount: progressFragments.filter(
          (fragment) => fragment.collected,
        ).length,
        totalFragmentCount: progressFragments.length,
        fragments: progressFragments,
        locations: progressLocations,
      };
    });
  }

  async enterLocation(
    userId: string,
    dto: EnterLocationDto,
  ): Promise<PlaythroughStateDto> {
    return this.transactionRunner.run(async (manager) => {
      const playthrough = await this.repository.findByIdForUpdate(
        dto.playthroughId,
        manager,
      );
      if (!playthrough) {
        throw new DomainException(
          HttpStatus.NOT_FOUND,
          'PLAYTHROUGH_NOT_FOUND',
          '存档不存在',
        );
      }
      this.assertOwnership(playthrough, userId);
      this.assertActiveState(playthrough);
      this.assertExpectedVersion(playthrough, dto.expectedVersion);
      if (playthrough.currentNodeId !== null) {
        throw new DomainException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'INVALID_STATE',
          '当前正在对话中，不能切换地点',
        );
      }
      const checkpoint = await this.assertWritableCheckpoint(
        playthrough,
        manager,
      );
      const target = await this.locationService.getLocationWithCurrentLayout(
        dto.locationId,
        manager,
      );
      if (!target) {
        throw new DomainException(
          HttpStatus.NOT_FOUND,
          'LOCATION_NOT_FOUND',
          `地点不存在：${dto.locationId}`,
        );
      }
      if (playthrough.currentLocationId === dto.locationId) {
        return this.buildState(
          playthrough,
          { fragmentIds: checkpoint.fragmentIds },
          manager,
        );
      }
      playthrough.currentLocationId = dto.locationId;
      playthrough.version = dto.expectedVersion + 1;
      const saved = await this.repository.save(playthrough, manager);
      await this.saveService.createCheckpoint(manager, {
        playthrough: saved,
        consumedNodeIds: checkpoint.consumedNodeIds,
        fragmentIds: checkpoint.fragmentIds,
        manifest: checkpoint.manifest,
        layoutVersion: target.layout.layoutVersion,
      });
      return this.buildState(
        saved,
        { fragmentIds: checkpoint.fragmentIds },
        manager,
      );
    });
  }

  async interactTrigger(
    userId: string,
    triggerId: string,
    dto: InteractTriggerDto,
  ): Promise<PlaythroughStateDto> {
    return this.transactionRunner.run(async (manager) => {
      const playthrough = await this.repository.findByIdForUpdate(
        dto.playthroughId,
        manager,
      );
      if (!playthrough) {
        throw new DomainException(
          HttpStatus.NOT_FOUND,
          'PLAYTHROUGH_NOT_FOUND',
          '存档不存在',
        );
      }
      this.assertOwnership(playthrough, userId);
      this.assertActiveState(playthrough);
      this.assertExpectedVersion(playthrough, dto.expectedVersion);
      const locationData =
        await this.locationService.getLocationWithCurrentLayout(
          playthrough.currentLocationId,
          manager,
        );
      if (!locationData) {
        throw new DomainException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'DATA_INTEGRITY_ERROR',
          `地点 ${playthrough.currentLocationId} 缺少布局`,
        );
      }
      const zone = locationData.layout.triggerZones.find(
        (item) => item.id === triggerId,
      );
      if (!zone) {
        throw new DomainException(
          HttpStatus.NOT_FOUND,
          'TRIGGER_NOT_FOUND',
          `触发区不存在：${triggerId}`,
        );
      }
      const checkpoint = await this.assertWritableCheckpoint(
        playthrough,
        manager,
      );
      const consumed = await this.repository.existsChoiceLogForNode(
        playthrough.id,
        zone.entryNodeId,
        manager,
      );
      if (consumed) {
        const completedNode = await this.storyService.findNode(
          zone.completedNodeId,
          manager,
        );
        if (!completedNode) {
          throw new DomainException(
            HttpStatus.INTERNAL_SERVER_ERROR,
            'DATA_INTEGRITY_ERROR',
            `缺少完成节点：${zone.completedNodeId}`,
          );
        }
        return this.buildState(
          playthrough,
          {
            fragmentIds: checkpoint.fragmentIds,
            visibleNodeOverride: completedNode,
          },
          manager,
        );
      }
      if (playthrough.currentNodeId === zone.entryNodeId) {
        return this.buildState(
          playthrough,
          { fragmentIds: checkpoint.fragmentIds },
          manager,
        );
      }
      if (playthrough.currentNodeId !== null) {
        throw new DomainException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'INVALID_STATE',
          '当前正在其他对话中，不能触发该区域',
        );
      }
      const entryNode = await this.storyService.findNode(
        zone.entryNodeId,
        manager,
      );
      if (!entryNode || entryNode.nodeType !== 'story') {
        throw new DomainException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'DATA_INTEGRITY_ERROR',
          `触发区入口节点无效：${zone.entryNodeId}`,
        );
      }
      playthrough.currentNodeId = entryNode.id;
      playthrough.status = 'active';
      playthrough.endingNodeId = null;
      playthrough.endedAt = null;
      playthrough.version = dto.expectedVersion + 1;
      const newFragmentIds: string[] = [];
      let updatedFragmentIds = checkpoint.fragmentIds;
      if (entryNode.rewardFragmentId) {
        const added = await this.repository.addFragmentIfAbsent(
          manager,
          playthrough.id,
          entryNode.rewardFragmentId,
          entryNode.id,
        );
        if (added) {
          newFragmentIds.push(entryNode.rewardFragmentId);
          updatedFragmentIds = [
            ...checkpoint.fragmentIds,
            entryNode.rewardFragmentId,
          ].sort();
        }
      }
      const saved = await this.repository.save(playthrough, manager);
      await this.saveService.createCheckpoint(manager, {
        playthrough: saved,
        consumedNodeIds: checkpoint.consumedNodeIds,
        fragmentIds: updatedFragmentIds,
        manifest: checkpoint.manifest,
        layoutVersion: locationData.layout.layoutVersion,
      });
      return this.buildState(
        saved,
        { fragmentIds: updatedFragmentIds, newFragmentIds },
        manager,
      );
    });
  }

  async submitChoice(
    userId: string,
    dto: SubmitChoiceDto,
  ): Promise<PlaythroughStateDto> {
    return this.submitChoiceWithRetry(userId, dto, 0);
  }

  private async submitChoiceWithRetry(
    userId: string,
    dto: SubmitChoiceDto,
    attempt: number,
  ): Promise<PlaythroughStateDto> {
    try {
      return await this.submitChoiceInTransaction(userId, dto);
    } catch (error) {
      if (!isRetryableTransactionError(error) || attempt >= 2) {
        throw error;
      }
      // 唯一键竞争或 InnoDB 锁冲突后重新进入事务：锁定当前 playthrough 后回读幂等日志。
      return this.submitChoiceWithRetry(userId, dto, attempt + 1);
    }
  }

  private async submitChoiceInTransaction(
    userId: string,
    dto: SubmitChoiceDto,
  ): Promise<PlaythroughStateDto> {
    return this.transactionRunner.run(async (manager) => {
      const playthrough = await this.repository.findByIdForUpdate(
        dto.playthroughId,
        manager,
      );
      if (!playthrough) {
        throw new DomainException(
          HttpStatus.NOT_FOUND,
          'PLAYTHROUGH_NOT_FOUND',
          '存档不存在',
        );
      }
      this.assertOwnership(playthrough, userId);
      const existingLog = await this.repository.findChoiceLogByUserAndKey(
        userId,
        dto.idempotencyKey,
        manager,
      );
      if (existingLog) {
        return this.replayExistingLog(existingLog, dto, playthrough.id);
      }
      this.assertActiveState(playthrough);
      this.assertExpectedVersion(playthrough, dto.expectedVersion);
      if (playthrough.currentNodeId !== dto.nodeId) {
        throw new DomainException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'INVALID_STATE',
          '请求节点不是当前可见节点',
        );
      }
      const checkpoint = await this.assertWritableCheckpoint(
        playthrough,
        manager,
      );
      const node = await this.storyService.findNode(dto.nodeId, manager);
      if (!node) {
        throw new DomainException(
          HttpStatus.NOT_FOUND,
          'NODE_NOT_FOUND',
          `节点不存在：${dto.nodeId}`,
        );
      }
      if (node.nodeType !== 'story') {
        throw new DomainException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'INVALID_STATE',
          '当前节点不可提交选项',
        );
      }
      const choice = await this.storyService.findChoice(dto.choiceId, manager);
      if (!choice) {
        throw new DomainException(
          HttpStatus.NOT_FOUND,
          'CHOICE_NOT_FOUND',
          `选项不存在：${dto.choiceId}`,
        );
      }
      if (choice.nodeId !== dto.nodeId) {
        throw new DomainException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'ILLEGAL_CHOICE',
          '选项不属于当前节点',
        );
      }
      if (
        !this.storyService.evaluatePrerequisite(
          choice.prerequisiteJson,
          checkpoint.fragmentIds.length,
        )
      ) {
        throw new DomainException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'PREREQUISITE_NOT_MET',
          '选项前置条件不满足',
        );
      }
      const nodeConsumed = await this.repository.existsChoiceLogForNode(
        playthrough.id,
        dto.nodeId,
        manager,
      );
      if (nodeConsumed) {
        throw new DomainException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'NODE_ALREADY_CONSUMED',
          '该节点已被消耗',
        );
      }
      let nextNode: StoryNodeEntity | null = null;
      if (choice.nextNodeId !== null) {
        nextNode = await this.storyService.findNode(
          choice.nextNodeId,
          manager,
        );
        if (!nextNode || nextNode.nodeType === 'completed') {
          throw new DomainException(
            HttpStatus.INTERNAL_SERVER_ERROR,
            'DATA_INTEGRITY_ERROR',
            `选项目标节点无效：${choice.nextNodeId}`,
          );
        }
      }
      const requestHash = this.computeRequestHash(dto);
      playthrough.version = dto.expectedVersion + 1;
      if (!nextNode) {
        playthrough.status = 'active';
        playthrough.currentNodeId = null;
        playthrough.endingNodeId = null;
        playthrough.endedAt = null;
      } else if (nextNode.nodeType === 'ending') {
        playthrough.status = 'ended';
        playthrough.currentNodeId = null;
        playthrough.endingNodeId = nextNode.id;
        playthrough.endedAt = new Date();
      } else {
        playthrough.status = 'active';
        playthrough.currentNodeId = nextNode.id;
        playthrough.endingNodeId = null;
        playthrough.endedAt = null;
      }
      const newFragmentIds: string[] = [];
      let updatedFragmentIds = checkpoint.fragmentIds;
      const rewardFragmentId = nextNode?.rewardFragmentId ?? null;
      if (rewardFragmentId !== null && nextNode !== null) {
        const added = await this.repository.addFragmentIfAbsent(
          manager,
          playthrough.id,
          rewardFragmentId,
          nextNode.id,
        );
        if (added) {
          newFragmentIds.push(rewardFragmentId);
          updatedFragmentIds = [
            ...checkpoint.fragmentIds,
            rewardFragmentId,
          ].sort();
        }
      }
      const saved = await this.repository.save(playthrough, manager);
      const consumedNodeIds = [
        ...new Set([...checkpoint.consumedNodeIds, dto.nodeId]),
      ].sort();
      const locationData =
        await this.locationService.getLocationWithCurrentLayout(
          saved.currentLocationId,
          manager,
        );
      if (!locationData) {
        throw new DomainException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'DATA_INTEGRITY_ERROR',
          `地点 ${saved.currentLocationId} 缺少布局`,
        );
      }
      const response = await this.buildState(
        saved,
        { fragmentIds: updatedFragmentIds, newFragmentIds },
        manager,
      );
      await this.repository.insertChoiceLog(manager, {
        userId,
        playthroughId: saved.id,
        idempotencyKey: dto.idempotencyKey,
        requestHash,
        nodeId: dto.nodeId,
        choiceId: dto.choiceId,
        nextNodeId: choice.nextNodeId,
        resultVersion: saved.version,
        responseSchemaVersion: RESPONSE_SCHEMA_VERSION,
        resultJson: response as unknown as Record<string, unknown>,
      });
      await this.saveService.createCheckpoint(manager, {
        playthrough: saved,
        consumedNodeIds,
        fragmentIds: updatedFragmentIds,
        manifest: checkpoint.manifest,
        layoutVersion: locationData.layout.layoutVersion,
      });
      return response;
    });
  }

  private assertOwnership(
    playthrough: PlaythroughEntity,
    userId: string,
  ): void {
    if (playthrough.userId !== userId) {
      throw new DomainException(
        HttpStatus.FORBIDDEN,
        'PLAYTHROUGH_FORBIDDEN',
        '无权访问该存档',
      );
    }
  }

  private assertExpectedVersion(
    playthrough: PlaythroughEntity,
    expectedVersion: number,
  ): void {
    if (playthrough.version !== expectedVersion) {
      throw new DomainException(
        HttpStatus.CONFLICT,
        'VERSION_CONFLICT',
        '存档版本已变化，请重新拉取当前快照',
      );
    }
  }

  private assertActiveState(playthrough: PlaythroughEntity): void {
    if (playthrough.status !== 'active') {
      throw new DomainException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'INVALID_STATE',
        '存档已结束，不能继续推进',
      );
    }
  }

  /**
   * 写事务内任何状态修改前的统一 checkpoint 校验：
   * 兼容性、事实源一致性与布局兼容必须与 getCurrent 保持同一语义。
   */
  private async assertWritableCheckpoint(
    playthrough: PlaythroughEntity,
    manager: EntityManager,
  ): Promise<WritableCheckpoint> {
    const consumedNodeIds = await this.repository.findConsumedNodeIds(
      playthrough.id,
      manager,
    );
    const fragmentIds = await this.repository.findFragmentIds(
      playthrough.id,
      manager,
    );
    const manifest = await this.storyService.getManifest();
    const snapshot = await this.saveService.getLatest(playthrough.id, manager);
    if (!snapshot) {
      throw new DomainException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'DATA_INTEGRITY_ERROR',
        '缺少最新存档快照',
      );
    }
    this.saveService.assertSnapshotCompatible(snapshot, manifest);
    this.saveService.assertSnapshotMatchesState(snapshot, {
      playthrough,
      consumedNodeIds,
      fragmentIds,
    });
    await this.locationService.assertSnapshotLayoutCompatible(
      playthrough.currentLocationId,
      snapshot.layoutVersion,
      manager,
    );
    return { consumedNodeIds, fragmentIds, manifest, snapshot };
  }

  private computeRequestHash(dto: SubmitChoiceDto): string {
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

  private replayExistingLog(
    log: PlaythroughChoiceLogEntity,
    dto: SubmitChoiceDto,
    currentPlaythroughId: string,
  ): PlaythroughStateDto {
    if (
      log.playthroughId !== currentPlaythroughId ||
      log.playthroughId !== dto.playthroughId ||
      log.requestHash !== this.computeRequestHash(dto)
    ) {
      throw new DomainException(
        HttpStatus.CONFLICT,
        'IDEMPOTENCY_CONFLICT',
        '幂等键已用于不同的请求内容',
      );
    }
    if (this.responseMigrations.needsMigration(log.responseSchemaVersion)) {
      if (!this.responseMigrations.hasMigration(log.responseSchemaVersion)) {
        throw new DomainException(
          HttpStatus.CONFLICT,
          'IDEMPOTENCY_RESPONSE_UNSUPPORTED',
          '幂等响应版本不受支持，请重新获取当前进度',
        );
      }
      let migrated: PlaythroughStateDto | null | undefined;
      try {
        migrated = this.responseMigrations.migrate(
          log.responseSchemaVersion,
          log.resultJson,
        );
      } catch {
        throw new DomainException(
          HttpStatus.CONFLICT,
          'IDEMPOTENCY_RESPONSE_UNSUPPORTED',
          '幂等响应版本迁移失败，请重新获取当前进度',
        );
      }
      // 迁移返回 null/undefined 或缺少关键字段一律视为失败，不重放旧结构
      if (
        !migrated ||
        typeof migrated !== 'object' ||
        typeof migrated.playthroughId !== 'string' ||
        (migrated.status !== 'active' && migrated.status !== 'ended') ||
        typeof migrated.version !== 'number'
      ) {
        throw new DomainException(
          HttpStatus.CONFLICT,
          'IDEMPOTENCY_RESPONSE_UNSUPPORTED',
          '幂等响应版本迁移结果不合法，请重新获取当前进度',
        );
      }
      return migrated;
    }
    return log.resultJson as unknown as PlaythroughStateDto;
  }

  private async buildState(
    playthrough: PlaythroughEntity,
    options: BuildStateOptions,
    manager?: EntityManager,
  ): Promise<PlaythroughStateDto> {
    const locationData =
      await this.locationService.getLocationWithCurrentLayout(
        playthrough.currentLocationId,
        manager,
      );
    if (!locationData) {
      throw new DomainException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'DATA_INTEGRITY_ERROR',
        `地点 ${playthrough.currentLocationId} 缺少布局`,
      );
    }
    let visibleNode: StoryNodeEntity | null = null;
    if (options.visibleNodeOverride) {
      visibleNode = options.visibleNodeOverride;
    } else if (playthrough.status === 'ended' && playthrough.endingNodeId) {
      visibleNode = await this.storyService.findNode(
        playthrough.endingNodeId,
        manager,
      );
    } else if (playthrough.status === 'active' && playthrough.currentNodeId) {
      visibleNode = await this.storyService.findNode(
        playthrough.currentNodeId,
        manager,
      );
    }
    let endingType: EndingType | null = null;
    if (playthrough.status === 'ended' && playthrough.endingNodeId) {
      const endingNode =
        visibleNode?.id === playthrough.endingNodeId
          ? visibleNode
          : await this.storyService.findNode(
              playthrough.endingNodeId,
              manager,
            );
      endingType = endingNode?.endingType ?? null;
    }
    const visibleChoices = visibleNode
      ? await this.storyService.getVisibleChoices(
          visibleNode.id,
          options.fragmentIds.length,
          manager,
        )
      : [];
    const fragments = await this.storyService.getFragments(
      options.fragmentIds,
      manager,
    );
    return {
      playthroughId: playthrough.id,
      status: playthrough.status,
      version: playthrough.version,
      location: locationData.location,
      layout: locationData.layout,
      currentNodeId: playthrough.currentNodeId,
      endingNodeId: playthrough.endingNodeId,
      endingType,
      visibleNode: visibleNode
        ? this.storyService.toNodeView(visibleNode)
        : null,
      visibleChoices,
      fragments,
      newFragmentIds: options.newFragmentIds ?? [],
    };
  }
}
