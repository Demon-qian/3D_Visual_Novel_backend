import { Injectable } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { StoryManifest } from './content/manifest';
import { loadStoryManifest } from './content/manifest-file';
import { StoryChoiceEntity } from './entities/story-choice.entity';
import { FragmentEntity } from './entities/fragment.entity';
import { StoryNodeEntity, type EndingType, type StoryNodeType } from './entities/story-node.entity';
import { evaluatePrerequisite } from './prerequisite';
import { StoryRepository } from './story.repository';

export interface StoryNodeView {
  id: string;
  nodeType: StoryNodeType;
  endingType: EndingType | null;
  speaker: string | null;
  text: string;
}

export interface StoryChoiceView {
  id: string;
  text: string;
  sortOrder: number;
}

export interface FragmentView {
  id: string;
  name: string;
  description: string | null;
  sortOrder: number;
}

@Injectable()
export class StoryService {
  private manifestPromise: Promise<StoryManifest> | null = null;

  constructor(private readonly repository: StoryRepository) {}

  getManifest(): Promise<StoryManifest> {
    if (!this.manifestPromise) {
      this.manifestPromise = Promise.resolve().then(() => loadStoryManifest());
    }
    return this.manifestPromise;
  }

  findNode(
    id: string,
    manager?: EntityManager,
  ): Promise<StoryNodeEntity | null> {
    return this.repository.findNodeById(id, manager);
  }

  findChoice(
    id: string,
    manager?: EntityManager,
  ): Promise<StoryChoiceEntity | null> {
    return this.repository.findChoiceById(id, manager);
  }

  getChoicesForNode(
    nodeId: string,
    manager?: EntityManager,
  ): Promise<StoryChoiceEntity[]> {
    return this.repository.findChoicesByNodeId(nodeId, manager);
  }

  evaluatePrerequisite(
    prerequisite: unknown,
    fragmentCount: number,
  ): boolean {
    return evaluatePrerequisite(prerequisite, fragmentCount);
  }

  async getVisibleChoices(
    nodeId: string,
    fragmentCount: number,
    manager?: EntityManager,
  ): Promise<StoryChoiceView[]> {
    const node = await this.repository.findNodeById(nodeId, manager);
    if (!node || node.nodeType !== 'story') {
      return [];
    }
    const choices = await this.repository.findChoicesByNodeId(nodeId, manager);
    return choices
      .filter((choice) =>
        evaluatePrerequisite(choice.prerequisiteJson, fragmentCount),
      )
      .map((choice) => this.toChoiceView(choice));
  }

  async listFragments(manager?: EntityManager): Promise<FragmentView[]> {
    const fragments = await this.repository.findAllFragments(manager);
    return fragments.map((fragment) => this.toFragmentView(fragment));
  }

  async getFragments(
    ids: readonly string[],
    manager?: EntityManager,
  ): Promise<FragmentView[]> {
    const fragments = await this.repository.findFragmentsByIds(ids, manager);
    return fragments.map((fragment) => this.toFragmentView(fragment));
  }

  toNodeView(node: StoryNodeEntity): StoryNodeView {
    return {
      id: node.id,
      nodeType: node.nodeType,
      endingType: node.endingType,
      speaker: node.speaker,
      text: node.text,
    };
  }

  toChoiceView(choice: StoryChoiceEntity): StoryChoiceView {
    return {
      id: choice.id,
      text: choice.text,
      sortOrder: choice.sortOrder,
    };
  }

  toFragmentView(fragment: FragmentEntity): FragmentView {
    return {
      id: fragment.id,
      name: fragment.name,
      description: fragment.description,
      sortOrder: fragment.sortOrder,
    };
  }
}
