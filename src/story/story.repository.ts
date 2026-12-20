import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, type EntityManager, Repository } from 'typeorm';
import { FragmentEntity } from './entities/fragment.entity';
import { StoryChoiceEntity } from './entities/story-choice.entity';
import { StoryNodeEntity } from './entities/story-node.entity';

@Injectable()
export class StoryRepository {
  constructor(
    @InjectRepository(StoryNodeEntity)
    private readonly nodes: Repository<StoryNodeEntity>,
    @InjectRepository(StoryChoiceEntity)
    private readonly choices: Repository<StoryChoiceEntity>,
    @InjectRepository(FragmentEntity)
    private readonly fragments: Repository<FragmentEntity>,
  ) {}

  findNodeById(
    id: string,
    manager?: EntityManager,
  ): Promise<StoryNodeEntity | null> {
    const repo = manager
      ? manager.getRepository(StoryNodeEntity)
      : this.nodes;
    return repo.findOneBy({ id });
  }

  findChoiceById(
    id: string,
    manager?: EntityManager,
  ): Promise<StoryChoiceEntity | null> {
    const repo = manager
      ? manager.getRepository(StoryChoiceEntity)
      : this.choices;
    return repo.findOneBy({ id });
  }

  findChoicesByNodeId(
    nodeId: string,
    manager?: EntityManager,
  ): Promise<StoryChoiceEntity[]> {
    const repo = manager
      ? manager.getRepository(StoryChoiceEntity)
      : this.choices;
    return repo.find({
      where: { nodeId },
      order: { sortOrder: 'ASC' },
    });
  }

  findAllFragments(manager?: EntityManager): Promise<FragmentEntity[]> {
    const repo = manager
      ? manager.getRepository(FragmentEntity)
      : this.fragments;
    return repo.find({ order: { sortOrder: 'ASC' } });
  }

  findFragmentsByIds(
    ids: readonly string[],
    manager?: EntityManager,
  ): Promise<FragmentEntity[]> {
    if (ids.length === 0) {
      return Promise.resolve([]);
    }
    const repo = manager
      ? manager.getRepository(FragmentEntity)
      : this.fragments;
    return repo.find({
      where: { id: In([...ids]) },
      order: { sortOrder: 'ASC' },
    });
  }
}
