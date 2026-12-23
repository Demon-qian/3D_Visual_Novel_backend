import { HttpStatus, Injectable, Optional } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { DomainException } from '../common/domain.exception';
import { SchemaMigrationRegistry } from '../common/schema-migration';
import {
  CURRENT_LAYOUT_SCHEMA_VERSION,
  LAYOUT_SCHEMA_MIGRATIONS,
  getLayoutContentSchema,
  type LayoutContent,
} from '../story/content/story-schema';
import { LocationEntity } from './entities/location.entity';
import { SceneLayoutEntity } from './entities/scene-layout.entity';
import {
  LayoutDtoFactory,
  type LocationView,
  type SceneLayoutView,
} from './location.types';
import { LocationRepository } from './location.repository';

export interface LocationWithLayout {
  location: LocationView;
  layout: SceneLayoutView;
}

@Injectable()
export class LocationService {
  constructor(
    private readonly repository: LocationRepository,
    @Optional()
    private readonly layoutMigrations: SchemaMigrationRegistry<
      unknown,
      LayoutContent
    > = LAYOUT_SCHEMA_MIGRATIONS,
  ) {}

  async getFirstLocationWithLayout(
    manager?: EntityManager,
  ): Promise<LocationWithLayout | null> {
    const location = await this.repository.findFirst(manager);
    if (!location) {
      return null;
    }
    const layout = await this.repository.findCurrentLayout(location.id, manager);
    if (!layout) {
      throw new DomainException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'DATA_INTEGRITY_ERROR',
        `地点 ${location.id} 缺少场景布局`,
      );
    }
    return this.compose(location, layout);
  }

  async listLocations(manager?: EntityManager): Promise<LocationView[]> {
    const locations = await this.repository.list(manager);
    return locations.map((location) =>
      LayoutDtoFactory.toLocationView(location),
    );
  }

  async listLocationsWithLayout(
    manager?: EntityManager,
  ): Promise<LocationWithLayout[]> {
    const locations = await this.repository.list(manager);
    const results: LocationWithLayout[] = [];
    for (const location of locations) {
      const layout = await this.repository.findCurrentLayout(location.id, manager);
      if (!layout) {
        throw new DomainException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'DATA_INTEGRITY_ERROR',
          `地点 ${location.id} 缺少场景布局`,
        );
      }
      results.push(this.compose(location, layout));
    }
    return results;
  }

  /**
   * 只读获取地点当前布局（未开局预览校园用）；不涉及 playthrough、不写任何状态。
   * 地点不存在返回 null；地点存在但缺布局视为数据完整性问题。
   */
  async getCurrentLayoutView(
    locationId: string,
    manager?: EntityManager,
  ): Promise<SceneLayoutView | null> {
    const location = await this.repository.findById(locationId, manager);
    if (!location) {
      return null;
    }
    const layout = await this.repository.findCurrentLayout(locationId, manager);
    if (!layout) {
      throw new DomainException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'DATA_INTEGRITY_ERROR',
        `地点 ${locationId} 缺少场景布局`,
      );
    }
    return this.compose(location, layout).layout;
  }

  async getLocationWithCurrentLayout(
    locationId: string,
    manager?: EntityManager,
  ): Promise<LocationWithLayout | null> {
    const location = await this.repository.findById(locationId, manager);
    if (!location) {
      return null;
    }
    const layout = await this.repository.findCurrentLayout(locationId, manager);
    if (!layout) {
      throw new DomainException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'DATA_INTEGRITY_ERROR',
        `地点 ${locationId} 缺少场景布局`,
      );
    }
    return this.compose(location, layout);
  }

  async assertSnapshotLayoutCompatible(
    locationId: string,
    snapshotLayoutVersion: number,
    manager?: EntityManager,
  ): Promise<void> {
    const current = await this.repository.findCurrentLayout(locationId, manager);
    if (!current) {
      throw new DomainException(
        HttpStatus.CONFLICT,
        'LAYOUT_INCOMPATIBLE',
        '当前地点缺少可用布局',
      );
    }
    const snapshotLayout = await this.repository.findLayoutByVersion(
      locationId,
      snapshotLayoutVersion,
      manager,
    );
    if (
      !snapshotLayout ||
      snapshotLayoutVersion < current.compatibleFromVersion ||
      snapshotLayoutVersion > current.layoutVersion
    ) {
      throw new DomainException(
        HttpStatus.CONFLICT,
        'LAYOUT_INCOMPATIBLE',
        `存档布局版本 ${snapshotLayoutVersion} 不在当前兼容范围内`,
      );
    }
    if (this.layoutMigrations.needsMigration(snapshotLayout.schemaVersion)) {
      const migratable =
        current.schemaVersion === CURRENT_LAYOUT_SCHEMA_VERSION &&
        this.layoutMigrations.hasMigration(snapshotLayout.schemaVersion);
      if (!migratable) {
        throw new DomainException(
          HttpStatus.CONFLICT,
          'LAYOUT_SCHEMA_UNSUPPORTED',
          '存档布局 schema 与当前布局不兼容',
        );
      }
      const schema = getLayoutContentSchema(current.schemaVersion);
      if (!schema) {
        throw new DomainException(
          HttpStatus.INTERNAL_SERVER_ERROR,
          'DATA_INTEGRITY_ERROR',
          `不支持的布局 schemaVersion：${current.schemaVersion}`,
        );
      }
      let migrated: LayoutContent | null | undefined;
      try {
        migrated = this.layoutMigrations.migrate(
          snapshotLayout.schemaVersion,
          snapshotLayout.layoutJson,
        );
      } catch {
        migrated = null;
      }
      if (!migrated || !schema.safeParse(migrated).success) {
        throw new DomainException(
          HttpStatus.CONFLICT,
          'LAYOUT_SCHEMA_UNSUPPORTED',
          '存档布局 schema 迁移失败',
        );
      }
    }
  }

  private compose(
    location: LocationEntity,
    layout: SceneLayoutEntity,
  ): LocationWithLayout {
    const schema = getLayoutContentSchema(layout.schemaVersion);
    if (!schema) {
      throw new DomainException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'DATA_INTEGRITY_ERROR',
        `不支持的布局 schemaVersion：${layout.schemaVersion}`,
      );
    }
    const parsed = schema.safeParse(layout.layoutJson);
    if (!parsed.success) {
      throw new DomainException(
        HttpStatus.INTERNAL_SERVER_ERROR,
        'DATA_INTEGRITY_ERROR',
        `布局 ${layout.id} 数据不符合 schemaVersion ${layout.schemaVersion}`,
      );
    }
    const content: LayoutContent = parsed.data;
    return {
      location: LayoutDtoFactory.toLocationView(location),
      layout: LayoutDtoFactory.toLayoutView(layout, content),
    };
  }
}
