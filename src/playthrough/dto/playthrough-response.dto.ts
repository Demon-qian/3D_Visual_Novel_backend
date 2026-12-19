import { ApiProperty } from '@nestjs/swagger';
import { LocationDto, SceneLayoutDto } from '../../location/dto/layout.dto';

export class NodeViewDto {
  @ApiProperty({ example: 'node_library_01' })
  id!: string;

  @ApiProperty({ example: 'story', enum: ['story', 'ending', 'completed'] })
  nodeType!: string;

  @ApiProperty({ type: String, nullable: true, example: null })
  endingType!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  speaker!: string | null;

  @ApiProperty({ example: '公告栏上贴着一张褪色的社团招新海报……' })
  text!: string;
}

export class ChoiceViewDto {
  @ApiProperty({ example: 'choice_library_01_take' })
  id!: string;

  @ApiProperty({ example: '取下纸条' })
  text!: string;

  @ApiProperty({ example: 0 })
  sortOrder!: number;
}

export class FragmentViewDto {
  @ApiProperty({ example: 'frag_library_notice' })
  id!: string;

  @ApiProperty({ example: '公告栏里的旧纸条' })
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ example: 1 })
  sortOrder!: number;
}

export class PlaythroughStateDto {
  @ApiProperty({ example: '1', description: 'playthrough 主键（字符串形式）' })
  playthroughId!: string;

  @ApiProperty({ example: 'active', enum: ['active', 'ended'] })
  status!: string;

  @ApiProperty({ example: 1 })
  version!: number;

  @ApiProperty({ type: LocationDto })
  location!: LocationDto;

  @ApiProperty({ type: SceneLayoutDto })
  layout!: SceneLayoutDto;

  @ApiProperty({ type: String, nullable: true, example: null })
  currentNodeId!: string | null;

  @ApiProperty({ type: String, nullable: true, example: null })
  endingNodeId!: string | null;

  @ApiProperty({
    type: String,
    nullable: true,
    enum: ['normal', 'true', null],
    example: null,
  })
  endingType!: string | null;

  @ApiProperty({ type: NodeViewDto, nullable: true })
  visibleNode!: NodeViewDto | null;

  @ApiProperty({ type: [ChoiceViewDto] })
  visibleChoices!: ChoiceViewDto[];

  @ApiProperty({ type: [FragmentViewDto] })
  fragments!: FragmentViewDto[];

  @ApiProperty({
    type: [String],
    example: [],
    description: '本次操作新获得的碎片 ID（无则为空数组）',
  })
  newFragmentIds!: string[];
}

export class CurrentPlaythroughResponseDto {
  @ApiProperty({
    example: true,
    description: '是否存在 active 存档（ended 存档仍会通过 playthrough 返回用于展示结局）',
  })
  hasActivePlaythrough!: boolean;

  @ApiProperty({
    type: PlaythroughStateDto,
    nullable: true,
    description: '当前进度（优先 active；无 active 时返回最近一次 ended 存档）',
  })
  playthrough!: PlaythroughStateDto | null;
}
