import { createHash } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { isDuplicateEntryError } from '../common/database-error';
import { DomainException } from '../common/domain.exception';
import { TransactionRunner } from '../database/transaction-runner';
import { LocationService } from '../location/location.service';
import { SaveService } from '../save/save.service';
import type { EndingType } from '../story/entities/story-node.entity';
import { StoryNodeEntity } from '../story/entities/story-node.entity';
import { StoryService } from '../story/story.service';
import { EnterLocationDto } from './dto/enter-location.dto';
import {
  CurrentPlaythroughResponseDto,
  PlaythroughStateDto,
} from './dto/playthrough-response.dto';
import { SubmitChoiceDto } from './dto/submit-choice.dto';
import { PlaythroughChoiceLogEntity } from './entities/playthrough-choice-log.entity';
import { PlaythroughEntity } from './entities/playthrough.entity';
import { PlaythroughRepository } from './playthrough.repository';

export const RESPONSE_SCHEMA_VERSION = 1;

interface BuildStateOptions {
  fragmentIds: readonly string[];
  visibleNodeOverride?: StoryNodeEntity;
  newFragmentIds?: string[];
}

@Injectable()
export class PlaythroughService {
  constructor(
    private readonly repository: PlaythroughRepository,
    private readonly storyService: StoryService,
    private readonly locationService: LocationService,
    private readonly saveService: SaveService,
    private readonly transactionRunner: TransactionRunner,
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
          await this.locationService.getFirstLocationWithLayout();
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
        return this.buildState(created, { fragmentIds: [] });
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
    const active = await this.repository.findActiveByUserId(userId);
    const playthrough = active ?? (await this.repository.findLatestByUserId(userId));
    if (!playthrough) {
      return { hasActivePlaythrough: false, playthrough: null };
    }
    this.assertOwnership(playthrough, userId);
    const consumedNodeIds = await this.repository.findConsumedNodeIds(
      playthrough.id,
    );
    const fragmentIds = await this.repository.findFragmentIds(playthrough.id);
    const manifest = await this.storyService.getManifest();
    const snapshot = await this.saveService.getLatest(playthrough.id);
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
    );
    const state = await this.buildState(playthrough, { fragmentIds });
    return {
      hasActivePlaythrough: playthrough.status === 'active',
      playthrough: state,
    };
  }

  async enterLocation(
    userId: string,
    dto: EnterLocationDto,
  ): Promise<PlaythroughStateDto> {
    return this.transactionRunner.run(async (manager) => {
      const playthrough = await this.repository.findActiveByUserIdForUpdate(
        userId,
        manager,
      );
      if (!playthrough) {
        throw new DomainException(
          HttpStatus.NOT_FOUND,
          'PLAYTHROUGH_NOT_FOUND',
          '没有进行中的游戏',
        );
      }
      this.assertOwnership(playthrough, userId);
      this.assertExpectedVersion(playthrough, dto.expectedVersion);
      this.assertActiveState(playthrough);
      if (playthrough.currentNodeId !== null) {
        throw new DomainException(
          HttpStatus.UNPROCESSABLE_ENTITY,
          'INVALID_STATE',
          '当前正在对话中，不能切换地点',
        );
      }
      const target = await this.locationService.getLocationWithCurrentLayout(
        dto.locationId,
      );
      if (!target) {
        throw new DomainException(
          HttpStatus.NOT_FOUND,
          'LOCATION_NOT_FOUND',
          `地点不存在：${dto.locationId}`,
        );
      }
      const fragmentIds = await this.repository.findFragmentIds(
        playthrough.id,
        manager,
      );
      if (playthrough.currentLocationId === dto.locationId) {
        return this.buildState(playthrough, { fragmentIds });
      }
      playthrough.currentLocationId = dto.locationId;
      playthrough.version = dto.expectedVersion + 1;
      const saved = await this.repository.save(playthrough, manager);
      const manifest = await this.storyService.getManifest();
      const consumedNodeIds = await this.repository.findConsumedNodeIds(
        saved.id,
        manager,
      );
      await this.saveService.createCheckpoint(manager, {
        playthrough: saved,
        consumedNodeIds,
        fragmentIds,
        manifest,
        layoutVersion: target.layout.layoutVersion,
      });
      return this.buildState(saved, { fragmentIds });
    });
  }

  async interactTrigger(
    userId: string,
    triggerId: string,
    expectedVersion: number,
  ): Promise<PlaythroughStateDto> {
    return this.transactionRunner.run(async (manager) => {
      const playthrough = await this.repository.findActiveByUserIdForUpdate(
        userId,
        manager,
      );
      if (!playthrough) {
        throw new DomainException(
          HttpStatus.NOT_FOUND,
          'PLAYTHROUGH_NOT_FOUND',
          '没有进行中的游戏',
        );
      }
      this.assertOwnership(playthrough, userId);
      this.assertExpectedVersion(playthrough, expectedVersion);
      this.assertActiveState(playthrough);
      const locationData =
        await this.locationService.getLocationWithCurrentLayout(
          playthrough.currentLocationId,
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
      const fragmentIds = await this.repository.findFragmentIds(
        playthrough.id,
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
        return this.buildState(playthrough, {
          fragmentIds,
          visibleNodeOverride: completedNode,
        });
      }
      if (playthrough.currentNodeId === zone.entryNodeId) {
        return this.buildState(playthrough, { fragmentIds });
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
      playthrough.version = expectedVersion + 1;
      const newFragmentIds: string[] = [];
      let updatedFragmentIds = fragmentIds;
      if (entryNode.rewardFragmentId) {
        const added = await this.repository.addFragmentIfAbsent(
          manager,
          playthrough.id,
          entryNode.rewardFragmentId,
          entryNode.id,
        );
        if (added) {
          newFragmentIds.push(entryNode.rewardFragmentId);
          updatedFragmentIds = [...fragmentIds, entryNode.rewardFragmentId].sort();
        }
      }
      const saved = await this.repository.save(playthrough, manager);
      const manifest = await this.storyService.getManifest();
      const consumedNodeIds = await this.repository.findConsumedNodeIds(
        saved.id,
        manager,
      );
      await this.saveService.createCheckpoint(manager, {
        playthrough: saved,
        consumedNodeIds,
        fragmentIds: updatedFragmentIds,
        manifest,
        layoutVersion: locationData.layout.layoutVersion,
      });
      return this.buildState(saved, {
        fragmentIds: updatedFragmentIds,
        newFragmentIds,
      });
    });
  }

  async submitChoice(
    userId: string,
    dto: SubmitChoiceDto,
  ): Promise<PlaythroughStateDto> {
    const preExistingLog = await this.repository.findChoiceLogByUserAndKey(
      userId,
      dto.idempotencyKey,
    );
    if (preExistingLog) {
      return this.replayExistingLog(preExistingLog, dto);
    }
    const active = await this.repository.findActiveByUserId(userId);
    if (!active) {
      throw new DomainException(
        HttpStatus.NOT_FOUND,
        'PLAYTHROUGH_NOT_FOUND',
        '没有进行中的游戏',
      );
    }
    this.assertOwnership(active, userId);
    const requestHash = this.computeRequestHash(active.id, dto);
    try {
      return await this.transactionRunner.run(async (manager) => {
        const playthrough = await this.repository.findActiveByUserIdForUpdate(
          userId,
          manager,
        );
        if (!playthrough) {
          throw new DomainException(
            HttpStatus.NOT_FOUND,
            'PLAYTHROUGH_NOT_FOUND',
            '没有进行中的游戏',
          );
        }
        this.assertOwnership(playthrough, userId);
        const existingInTx = await this.repository.findChoiceLogByUserAndKey(
          userId,
          dto.idempotencyKey,
          manager,
        );
        if (existingInTx) {
          return this.replayExistingLog(existingInTx, dto);
        }
        this.assertExpectedVersion(playthrough, dto.expectedVersion);
        this.assertActiveState(playthrough);
        if (playthrough.currentNodeId !== dto.nodeId) {
          throw new DomainException(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'INVALID_STATE',
            '请求节点不是当前可见节点',
          );
        }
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
        const choice = await this.storyService.findChoice(
          dto.choiceId,
          manager,
        );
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
        const fragmentIds = await this.repository.findFragmentIds(
          playthrough.id,
          manager,
        );
        if (
          !this.storyService.evaluatePrerequisite(
            choice.prerequisiteJson,
            fragmentIds.length,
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
        let updatedFragmentIds = fragmentIds;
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
            updatedFragmentIds = [...fragmentIds, rewardFragmentId].sort();
          }
        }
        const saved = await this.repository.save(playthrough, manager);
        const previousConsumed = await this.repository.findConsumedNodeIds(
          saved.id,
          manager,
        );
        const consumedNodeIds = [
          ...new Set([...previousConsumed, dto.nodeId]),
        ].sort();
        const locationData =
          await this.locationService.getLocationWithCurrentLayout(
            saved.currentLocationId,
          );
        if (!locationData) {
          throw new DomainException(
            HttpStatus.INTERNAL_SERVER_ERROR,
            'DATA_INTEGRITY_ERROR',
            `地点 ${saved.currentLocationId} 缺少布局`,
          );
        }
        const manifest = await this.storyService.getManifest();
        const response = await this.buildState(saved, {
          fragmentIds: updatedFragmentIds,
          newFragmentIds,
        });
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
          manifest,
          layoutVersion: locationData.layout.layoutVersion,
        });
        return response;
      });
    } catch (error) {
      if (isDuplicateEntryError(error)) {
        const existingAfter = await this.repository.findChoiceLogByUserAndKey(
          userId,
          dto.idempotencyKey,
        );
        if (existingAfter) {
          return this.replayExistingLog(existingAfter, dto);
        }
        if (
          await this.repository.existsChoiceLogForNode(active.id, dto.nodeId)
        ) {
          throw new DomainException(
            HttpStatus.UNPROCESSABLE_ENTITY,
            'NODE_ALREADY_CONSUMED',
            '该节点已被消耗',
          );
        }
      }
      throw error;
    }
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

  private computeRequestHash(
    playthroughId: string,
    dto: SubmitChoiceDto,
  ): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          playthroughId,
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
  ): PlaythroughStateDto {
    if (log.requestHash !== this.computeRequestHash(log.playthroughId, dto)) {
      throw new DomainException(
        HttpStatus.CONFLICT,
        'IDEMPOTENCY_CONFLICT',
        '幂等键已用于不同的请求内容',
      );
    }
    if (log.responseSchemaVersion !== RESPONSE_SCHEMA_VERSION) {
      throw new DomainException(
        HttpStatus.CONFLICT,
        'IDEMPOTENCY_RESPONSE_UNSUPPORTED',
        '幂等响应版本不受支持，请重新获取当前进度',
      );
    }
    return log.resultJson as unknown as PlaythroughStateDto;
  }

  private async buildState(
    playthrough: PlaythroughEntity,
    options: BuildStateOptions,
  ): Promise<PlaythroughStateDto> {
    const locationData =
      await this.locationService.getLocationWithCurrentLayout(
        playthrough.currentLocationId,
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
      visibleNode = await this.storyService.findNode(playthrough.endingNodeId);
    } else if (playthrough.status === 'active' && playthrough.currentNodeId) {
      visibleNode = await this.storyService.findNode(playthrough.currentNodeId);
    }
    let endingType: EndingType | null = null;
    if (playthrough.status === 'ended' && playthrough.endingNodeId) {
      const endingNode =
        visibleNode?.id === playthrough.endingNodeId
          ? visibleNode
          : await this.storyService.findNode(playthrough.endingNodeId);
      endingType = endingNode?.endingType ?? null;
    }
    const visibleChoices = visibleNode
      ? await this.storyService.getVisibleChoices(
          visibleNode.id,
          options.fragmentIds.length,
        )
      : [];
    const fragments = await this.storyService.getFragments(options.fragmentIds);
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
