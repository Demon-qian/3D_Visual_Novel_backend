import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Min } from 'class-validator';

export class InteractTriggerDto {
  @ApiProperty({ example: 1, description: '当前 playthrough 版本（乐观锁）' })
  @IsInt()
  @Min(1)
  expectedVersion!: number;
}
