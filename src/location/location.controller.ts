import {
  Controller,
  Get,
  HttpStatus,
  Param,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { RequireAuthGuard } from '../auth/require-auth.guard';
import { ErrorResponseDto } from '../common/error-response.dto';
import { DomainException } from '../common/domain.exception';
import { BusinessIdPipe } from '../common/pipes/business-id.pipe';
import { LocationDto, SceneLayoutDto } from './dto/layout.dto';
import { LocationService } from './location.service';
import type { LocationView, SceneLayoutView } from './location.types';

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

  @Get(':locationId/layout')
  @UseGuards(RequireAuthGuard)
  @ApiOperation({
    summary: '只读获取地点当前布局',
    description:
      '阶段六新增：未开局预览校园使用。只读当前布局 DTO，不创建 playthrough、不写 checkpoint、不改变进度。',
  })
  @ApiParam({
    name: 'locationId',
    example: 'loc_campus',
    description: '地点业务 ID',
  })
  @ApiOkResponse({ type: SceneLayoutDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: '参数校验失败（VALIDATION_FAILED）',
  })
  @ApiResponse({
    status: 401,
    type: ErrorResponseDto,
    description: '未认证（UNAUTHENTICATED）',
  })
  @ApiResponse({
    status: 404,
    type: ErrorResponseDto,
    description: '地点不存在（LOCATION_NOT_FOUND）',
  })
  @ApiResponse({
    status: 500,
    type: ErrorResponseDto,
    description: '数据完整性错误（DATA_INTEGRITY_ERROR）',
  })
  async getLayout(
    @Param('locationId', BusinessIdPipe) locationId: string,
  ): Promise<SceneLayoutView> {
    const layout = await this.locationService.getCurrentLayoutView(locationId);
    if (!layout) {
      throw new DomainException(
        HttpStatus.NOT_FOUND,
        'LOCATION_NOT_FOUND',
        `地点不存在：${locationId}`,
      );
    }
    return layout;
  }
}
