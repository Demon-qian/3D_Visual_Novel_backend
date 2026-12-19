import type { EntityManager } from 'typeorm';
import type { StoryManifest } from '../../story/content/manifest';
import type { StoryContent } from '../../story/content/story-schema';
import { LocationEntity } from '../../location/entities/location.entity';
import { SceneLayoutEntity } from '../../location/entities/scene-layout.entity';
import { FragmentEntity } from '../../story/entities/fragment.entity';
import { StoryChoiceEntity } from '../../story/entities/story-choice.entity';
import { StoryNodeEntity } from '../../story/entities/story-node.entity';

export interface ContentSeedSummary {
  contentVersion: string;
  locations: number;
  fragments: number;
  sceneLayouts: number;
  storyNodes: number;
  storyChoices: number;
}


/**
 * 在调用方事务内按业务 ID 幂等写入当前内容包。
 * 使用 save()（按主键 SELECT 后 INSERT 或 UPDATE 非主键列），不用
 * INSERT ... ON DUPLICATE KEY UPDATE——后者在二级唯一键（如 sortOrder）冲突时
 * 会对历史行执行带主键赋值的 UPDATE，被外键 RESTRICT 挡下即报
 * ER_ROW_IS_REFERENCED_2，未被挡下则会改写历史行主键。
 * 只写入当前内容包中的行；历史行(不在本次内容包内)不做更新或删除。
 */
export async function seedContent(
  manager: EntityManager,
  content: StoryContent,
  manifest: StoryManifest,
): Promise<ContentSeedSummary> {
  const contentVersion = manifest.contentVersion;

  if (content.locations.length > 0) {
    await manager.getRepository(LocationEntity).save(
      content.locations.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        sortOrder: item.sortOrder,
        contentVersion,
      })),
    );
  }

  if (content.fragments.length > 0) {
    await manager.getRepository(FragmentEntity).save(
      content.fragments.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        sortOrder: item.sortOrder,
        contentVersion,
      })),
    );
  }

  if (content.storyNodes.length > 0) {
    await manager.getRepository(StoryNodeEntity).save(
      content.storyNodes.map((item) => ({
        id: item.id,
        locationId: item.locationId,
        nodeType: item.nodeType,
        endingType: item.endingType,
        speaker: item.speaker,
        text: item.text,
        rewardFragmentId: item.rewardFragmentId,
        contentVersion,
      })),
    );
  }

  if (content.storyChoices.length > 0) {
    await manager.getRepository(StoryChoiceEntity).save(
      content.storyChoices.map((item) => ({
        id: item.id,
        nodeId: item.nodeId,
        text: item.text,
        nextNodeId: item.nextNodeId,
        sortOrder: item.sortOrder,
        prerequisiteJson:
          item.prerequisite === null ? null : { ...item.prerequisite },
        contentVersion,
      })),
    );
  }

  if (content.sceneLayouts.length > 0) {
    await manager.getRepository(SceneLayoutEntity).save(
      content.sceneLayouts.map((item) => ({
        id: item.id,
        locationId: item.locationId,
        layoutVersion: item.layoutVersion,
        schemaVersion: item.schemaVersion,
        compatibleFromVersion: item.compatibleFromVersion,
        layoutJson: { ...item.layout },
        contentVersion,
      })),
    );
  }

  return {
    contentVersion,
    locations: content.locations.length,
    fragments: content.fragments.length,
    sceneLayouts: content.sceneLayouts.length,
    storyNodes: content.storyNodes.length,
    storyChoices: content.storyChoices.length,
  };
}
