import { ApiProperty } from '@nestjs/swagger';

export class HealthResponseDto {
  @ApiProperty({ example: 'ok', description: '服务健康状态' })
  readonly status: string = 'ok';

  @ApiProperty({ example: '3d-visual-novel-backend', description: '服务标识' })
  readonly service: string = '3d-visual-novel-backend';
}
