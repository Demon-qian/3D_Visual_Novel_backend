import { ApiProperty } from '@nestjs/swagger';

export class ErrorResponseDto {
  @ApiProperty({ type: String, example: 'VALIDATION_FAILED', description: '稳定的错误码' })
  readonly code!: string;

  @ApiProperty({ type: String, example: '请求参数不合法', description: '可读错误信息' })
  readonly message!: string;

  @ApiProperty({
    type: String,
    example: '0f6c8f6e-3c5e-4b0e-9d9a-0b6f3f6f6f6f',
    description: '请求追踪 ID',
  })
  readonly requestId!: string;
}
