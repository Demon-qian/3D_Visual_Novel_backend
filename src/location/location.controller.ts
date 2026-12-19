import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { RequireAuthGuard } from '../auth/require-auth.guard';
import { ErrorResponseDto } from '../common/error-response.dto';
import { LocationDto } from './dto/layout.dto';
import { LocationService } from './location.service';
import type { LocationView } from './location.types';

@ApiTags('locations')
@Controller('locations')
export class LocationController {
  constructor(private readonly locationService: LocationService) {}

  @Get()
  @UseGuards(RequireAuthGuard)
  @ApiOperation({
    summary: '获取地点列表',
    description: '按 sortOrder 升序返回全部地点，供大厅/漫游层做地点切换。',
  })
  @ApiOkResponse({ type: LocationDto, isArray: true })
  @ApiResponse({
    status: 401,
    type: ErrorResponseDto,
    description: '未认证（UNAUTHENTICATED）',
  })
  @ApiResponse({
    status: 500,
    type: ErrorResponseDto,
    description: '数据完整性错误（DATA_INTEGRITY_ERROR）',
  })
  list(): Promise<LocationView[]> {
    return this.locationService.listLocations();
  }
}
