import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { EntityManager, Repository } from 'typeorm';
import { LocationEntity } from './entities/location.entity';
import { SceneLayoutEntity } from './entities/scene-layout.entity';

@Injectable()
export class LocationRepository {
  constructor(
    @InjectRepository(LocationEntity)
    private readonly locations: Repository<LocationEntity>,
    @InjectRepository(SceneLayoutEntity)
    private readonly layouts: Repository<SceneLayoutEntity>,
  ) {}

  findById(
    id: string,
    manager?: EntityManager,
  ): Promise<LocationEntity | null> {
    const repo = manager
      ? manager.getRepository(LocationEntity)
      : this.locations;
    return repo.findOneBy({ id });
  }

  list(manager?: EntityManager): Promise<LocationEntity[]> {
    const repo = manager
      ? manager.getRepository(LocationEntity)
      : this.locations;
    return repo.find({ order: { sortOrder: 'ASC' } });
  }

  async findFirst(manager?: EntityManager): Promise<LocationEntity | null> {
    const repo = manager
      ? manager.getRepository(LocationEntity)
      : this.locations;
    const locations = await repo.find({
      order: { sortOrder: 'ASC' },
      take: 1,
    });
    return locations[0] ?? null;
  }

  findCurrentLayout(
    locationId: string,
    manager?: EntityManager,
  ): Promise<SceneLayoutEntity | null> {
    const repo = manager
      ? manager.getRepository(SceneLayoutEntity)
      : this.layouts;
    return repo.findOne({
      where: { locationId },
      order: { layoutVersion: 'DESC' },
    });
  }

  findLayoutByVersion(
    locationId: string,
    layoutVersion: number,
    manager?: EntityManager,
  ): Promise<SceneLayoutEntity | null> {
    const repo = manager
      ? manager.getRepository(SceneLayoutEntity)
      : this.layouts;
    return repo.findOneBy({ locationId, layoutVersion });
  }
}
