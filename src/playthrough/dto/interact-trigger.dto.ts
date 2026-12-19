import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Matches, Min } from 'class-validator';

export class InteractTriggerDto {
  @ApiProperty({ example: '1', description: '目标 playthrough ID（字符串形式的自增主键）' })
  @IsString()
  @Matches(/^[0-9]{1,20}$/, { message: 'playthroughId 必须是数字字符串' })
  playthroughId!: string;

  @ApiProperty({ example: 1, description: '当前 playthrough 版本（乐观锁）' })
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}
