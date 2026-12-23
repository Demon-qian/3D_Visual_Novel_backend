import { ApiProperty } from '@nestjs/swagger';

export class LocationDto {
  @ApiProperty({ example: 'loc_library' })
  id!: string;

  @ApiProperty({ example: '图书馆' })
  name!: string;

  @ApiProperty({ type: String, nullable: true, example: '校园里的旧图书馆' })
  description!: string | null;
}

export class LayoutSpawnDto {
  @ApiProperty({ example: 0 })
  x!: number;

  @ApiProperty({ example: 0 })
  y!: number;

  @ApiProperty({ example: 0 })
  z!: number;

  @ApiProperty({ example: 0 })
  yaw!: number;
}

export class BoundsDto {
  @ApiProperty({ example: -1 })
  minX!: number;

  @ApiProperty({ example: 0 })
  minY!: number;

  @ApiProperty({ example: -1 })
  minZ!: number;

  @ApiProperty({ example: 1 })
  maxX!: number;

  @ApiProperty({ example: 2 })
  maxY!: number;

  @ApiProperty({ example: 1 })
  maxZ!: number;
}

export class GeometryBoxDto {
  @ApiProperty({ example: 'building_main' })
  id!: string;

  @ApiProperty({ example: 'box' })
  type!: string;

  @ApiProperty({ type: BoundsDto })
  bounds!: BoundsDto;
}

export class LayoutGeometryDto {
  @ApiProperty({ type: [GeometryBoxDto] })
  buildings!: GeometryBoxDto[];

  @ApiProperty({ type: [GeometryBoxDto] })
  colliders!: GeometryBoxDto[];
}

export class TriggerZoneDto {
  @ApiProperty({ example: 'zone_library_notice' })
  id!: string;

  @ApiProperty({ type: BoundsDto })
  bounds!: BoundsDto;

  @ApiProperty({ example: '查看公告栏' })
  prompt!: string;

  @ApiProperty({ example: 'node_library_01' })
  entryNodeId!: string;

  @ApiProperty({ example: 'node_library_done' })
  completedNodeId!: string;
}

export class PortalDto {
  @ApiProperty({ example: 'portal_campus_library' })
  id!: string;

  @ApiProperty({ type: BoundsDto })
  bounds!: BoundsDto;

  @ApiProperty({ example: '进入图书馆' })
  prompt!: string;

  @ApiProperty({ example: 'loc_library' })
  targetLocationId!: string;
}

export class SceneLayoutDto {
  @ApiProperty({ example: 'layout_library_v1' })
  id!: string;

  @ApiProperty({ example: 'loc_library' })
  locationId!: string;

  @ApiProperty({ example: 1 })
  layoutVersion!: number;

  @ApiProperty({ example: 1 })
  schemaVersion!: number;

  @ApiProperty({ example: 1 })
  compatibleFromVersion!: number;

  @ApiProperty({ type: LayoutSpawnDto })
  spawn!: LayoutSpawnDto;

  @ApiProperty({ type: LayoutGeometryDto })
  geometry!: LayoutGeometryDto;

  @ApiProperty({ type: [TriggerZoneDto] })
  triggerZones!: TriggerZoneDto[];

  @ApiProperty({
    type: [PortalDto],
    description: '阶段六新增：校园建筑门口/室内出口的门户（旧布局为空数组）',
  })
  portals!: PortalDto[];
}
