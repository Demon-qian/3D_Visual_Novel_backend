import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Matches, Min } from 'class-validator';
import { BUSINESS_ID_PATTERN } from '../../story/content/story-schema';

export class SubmitChoiceDto {
  @ApiProperty({ example: '1', description: '目标 playthrough ID（字符串形式的自增主键）' })
  @IsString()
  @Matches(/^[0-9]{1,20}$/, { message: 'playthroughId 必须是数字字符串' })
  playthroughId!: string;

  @ApiProperty({ example: 'node_library_01', description: '当前可见节点 ID' })
  @IsString()
  @Matches(BUSINESS_ID_PATTERN, { message: 'nodeId 必须是合法业务 ID' })
  nodeId!: string;

  @ApiProperty({
    example: 'choice_library_01_take',
    description: '所选选项 ID',
  })
  @IsString()
  @Matches(BUSINESS_ID_PATTERN, { message: 'choiceId 必须是合法业务 ID' })
  choiceId!: string;

  @ApiProperty({ example: 2, description: '当前 playthrough 版本（乐观锁）' })
  @IsInt()
  @Min(1)
  expectedVersion!: number;

  @ApiProperty({
    example: 'ck_library_01_take_0001',
    description: '幂等键（每次点击新生成，重试沿用原键与原请求体）',
  })
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,64}$/, {
    message: 'idempotencyKey 必须匹配 ^[A-Za-z0-9_-]{1,64}$',
  })
  idempotencyKey!: string;
}
