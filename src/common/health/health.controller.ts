import { Controller, Get } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ErrorResponseDto } from '../error-response.dto';
import { HealthResponseDto } from './health.dto';

const REQUEST_ID_HEADER = {
  'X-Request-Id': {
    description: '请求追踪 ID',
    schema: { type: 'string' },
  },
};

@ApiTags('health')
@Controller('health')
export class HealthController {
  @Get()
  @ApiOperation({ summary: '健康检查' })
  @ApiOkResponse({ type: HealthResponseDto, headers: REQUEST_ID_HEADER })
  @ApiResponse({
    status: 500,
    description: '统一错误响应（诊断用）',
    type: ErrorResponseDto,
    headers: REQUEST_ID_HEADER,
  })
  getHealth(): HealthResponseDto {
    return new HealthResponseDto();
  }
}
