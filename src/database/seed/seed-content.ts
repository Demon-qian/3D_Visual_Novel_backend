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
 * 在调用方事务内按业务 ID 幂等 upsert 当前内容包。
 * 只写入当前内容包中的行；历史行(不在本次内容包内)不做更新或删除。
 */
export async function seedContent(
  manager: EntityManager,
  content: StoryContent,
  manifest: StoryManifest,
): Promise<ContentSeedSummary> {
  const contentVersion = manifest.contentVersion;

  if (content.locations.length > 0) {
    await manager.getRepository(LocationEntity).upsert(
      content.locations.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        sortOrder: item.sortOrder,
        contentVersion,
      })),
      ['id'],
    );
  }

  if (content.fragments.length > 0) {
    await manager.getRepository(FragmentEntity).upsert(
      content.fragments.map((item) => ({
        id: item.id,
        name: item.name,
        description: item.description,
        sortOrder: item.sortOrder,
        contentVersion,
      })),
      ['id'],
    );
  }

  if (content.storyNodes.length > 0) {
    await manager.getRepository(StoryNodeEntity).upsert(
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
      ['id'],
    );
  }

  if (content.storyChoices.length > 0) {
    await manager.getRepository(StoryChoiceEntity).upsert(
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
      ['id'],
    );
  }

  if (content.sceneLayouts.length > 0) {
    await manager.getRepository(SceneLayoutEntity).upsert(
      content.sceneLayouts.map((item) => ({
        id: item.id,
        locationId: item.locationId,
        layoutVersion: item.layoutVersion,
        schemaVersion: item.schemaVersion,
        compatibleFromVersion: item.compatibleFromVersion,
        layoutJson: { ...item.layout },
        contentVersion,
      })),
      ['id'],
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
