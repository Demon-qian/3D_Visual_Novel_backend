import { ApiProperty } from '@nestjs/swagger';

export class ProgressFragmentDto {
  @ApiProperty({ example: 'frag_library_notice' })
  id!: string;

  @ApiProperty({ example: '褪色社团海报' })
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ example: 1 })
  sortOrder!: number;

  @ApiProperty({
    example: false,
    description: '当前玩家是否已收集该碎片',
  })
  collected!: boolean;
}

export class ProgressZoneDto {
  @ApiProperty({ example: 'zone_library_notice' })
  id!: string;

  @ApiProperty({ example: '查看公告栏' })
  prompt!: string;

  @ApiProperty({ example: 'node_library_01' })
  entryNodeId!: string;

  @ApiProperty({ example: 'node_library_done' })
  completedNodeId!: string;

  @ApiProperty({
    example: false,
    description: '当前玩家是否已完成该触发区（入口节点已被消耗）',
  })
  completed!: boolean;
}

export class ProgressLocationDto {
  @ApiProperty({ example: 'loc_library' })
  id!: string;

  @ApiProperty({ example: '图书馆' })
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({
    example: true,
    description: '当前玩家是否到访过该地点（当前所在地点或历史 checkpoint 中出现过）',
  })
  visited!: boolean;

  @ApiProperty({ example: 0, description: '已完成的触发区数量' })
  completedZones!: number;

  @ApiProperty({ example: 1, description: '当前布局的触发区总数' })
  totalZones!: number;

  @ApiProperty({ type: [ProgressZoneDto] })
  zones!: ProgressZoneDto[];
}

export class PlaythroughProgressDto {
  @ApiProperty({
    example: true,
    description: '是否存在 active 存档（ended 存档仍会返回其进度用于图鉴展示）',
  })
  hasActivePlaythrough!: boolean;

  @ApiProperty({ type: String, nullable: true, example: '1' })
  playthroughId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    enum: ['active', 'ended', null],
    example: 'active',
  })
  status!: string | null;

  @ApiProperty({ type: String, nullable: true, example: 'loc_library' })
  currentLocationId!: string | null;

  @ApiProperty({ example: 0, description: '已收集碎片数量' })
  collectedFragmentCount!: number;

  @ApiProperty({ example: 5, description: '内容包中的碎片总数' })
  totalFragmentCount!: number;

  @ApiProperty({
    type: [ProgressFragmentDto],
    description: '全量碎片图鉴（含未收集项，便于前端展示）',
  })
  fragments!: ProgressFragmentDto[];

  @ApiProperty({
    type: [ProgressLocationDto],
    description: '全部地点及其当前布局触发区的完成状态',
  })
  locations!: ProgressLocationDto[];
}
