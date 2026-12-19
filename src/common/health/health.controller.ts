import { Controller, Get, HttpStatus } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { DomainException } from '../domain.exception';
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
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  @Get()
  @ApiOperation({ summary: '存活探针（liveness）' })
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

  @Get('ready')
  @ApiOperation({ summary: '就绪探针（readiness）：检查数据库连接与 SELECT 1' })
  @ApiOkResponse({ type: HealthResponseDto, headers: REQUEST_ID_HEADER })
  @ApiResponse({
    status: 503,
    description: '数据库未就绪（SERVICE_UNAVAILABLE）',
    type: ErrorResponseDto,
    headers: REQUEST_ID_HEADER,
  })
  async getReady(): Promise<HealthResponseDto> {
    if (!this.dataSource.isInitialized) {
      throw new DomainException(
        HttpStatus.SERVICE_UNAVAILABLE,
        'SERVICE_UNAVAILABLE',
        '数据库连接未就绪',
      );
    }
    try {
      await this.dataSource.query('SELECT 1');
    } catch {
      throw new DomainException(
        HttpStatus.SERVICE_UNAVAILABLE,
        'SERVICE_UNAVAILABLE',
        '数据库探针失败',
      );
    }
    return new HealthResponseDto();
  }
}
