import type { LayoutContent } from '../story/content/story-schema';
import type {
  BoundsDto,
  GeometryBoxDto,
  LayoutSpawnDto,
  PortalDto,
  SceneLayoutDto,
  TriggerZoneDto,
} from './dto/layout.dto';
import type { LocationEntity } from './entities/location.entity';
import type { SceneLayoutEntity } from './entities/scene-layout.entity';

export interface LocationView {
  id: string;
  name: string;
  description: string | null;
}

export type SceneLayoutView = SceneLayoutDto;

function cloneBounds(bounds: LayoutContent['triggerZones'][number]['bounds']): BoundsDto {
  return {
    minX: bounds.minX,
    minY: bounds.minY,
    minZ: bounds.minZ,
    maxX: bounds.maxX,
    maxY: bounds.maxY,
    maxZ: bounds.maxZ,
  };
}

function cloneGeometryBoxes(
  boxes: LayoutContent['geometry']['buildings'],
): GeometryBoxDto[] {
  return boxes.map((box) => ({
    id: box.id,
    type: box.type,
    bounds: cloneBounds(box.bounds),
  }));
}

function cloneSpawn(spawn: LayoutContent['spawn']): LayoutSpawnDto {
  return { x: spawn.x, y: spawn.y, z: spawn.z, yaw: spawn.yaw };
}

function cloneTriggerZones(
  zones: LayoutContent['triggerZones'],
): TriggerZoneDto[] {
  return zones.map((zone) => ({
    id: zone.id,
    bounds: cloneBounds(zone.bounds),
    prompt: zone.prompt,
    entryNodeId: zone.entryNodeId,
    completedNodeId: zone.completedNodeId,
  }));
}

function clonePortals(portals: LayoutContent['portals']): PortalDto[] {
  return (portals ?? []).map((portal) => ({
    id: portal.id,
    bounds: cloneBounds(portal.bounds),
    prompt: portal.prompt,
    targetLocationId: portal.targetLocationId,
  }));
}

export const LayoutDtoFactory = {
  toLocationView(location: LocationEntity): LocationView {
    return {
      id: location.id,
      name: location.name,
      description: location.description,
    };
  },

  toLayoutView(
    layout: SceneLayoutEntity,
    content: LayoutContent,
  ): SceneLayoutView {
    return {
      id: layout.id,
      locationId: layout.locationId,
      layoutVersion: layout.layoutVersion,
      schemaVersion: layout.schemaVersion,
      compatibleFromVersion: layout.compatibleFromVersion,
      spawn: cloneSpawn(content.spawn),
      geometry: {
        buildings: cloneGeometryBoxes(content.geometry.buildings),
        colliders: cloneGeometryBoxes(content.geometry.colliders),
      },
      triggerZones: cloneTriggerZones(content.triggerZones),
      portals: clonePortals(content.portals),
    };
  },
};
