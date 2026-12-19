import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Matches, Min } from 'class-validator';
import { BUSINESS_ID_PATTERN } from '../../story/content/story-schema';

export class EnterLocationDto {
  @ApiProperty({ example: 'loc_library', description: '目标地点业务 ID' })
  @IsString()
  @Matches(BUSINESS_ID_PATTERN, { message: 'locationId 必须是合法业务 ID' })
  locationId!: string;

  @ApiProperty({ example: 1, description: '当前 playthrough 版本（乐观锁）' })
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}
