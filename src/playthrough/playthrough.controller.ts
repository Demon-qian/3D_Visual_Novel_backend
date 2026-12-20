import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { CsrfGuard } from '../auth/csrf.guard';
import { RequireAuthGuard } from '../auth/require-auth.guard';
import type { SessionUser } from '../auth/auth.service';
import { ErrorResponseDto } from '../common/error-response.dto';
import { EnterLocationDto } from './dto/enter-location.dto';
import {
  CurrentPlaythroughResponseDto,
  PlaythroughStateDto,
} from './dto/playthrough-response.dto';
import { PlaythroughProgressDto } from './dto/progress-response.dto';
import { SubmitChoiceDto } from './dto/submit-choice.dto';
import { PlaythroughOwnershipGuard } from './playthrough-ownership.guard';
import { PlaythroughService } from './playthrough.service';

@ApiTags('playthroughs')
@Controller('playthroughs')
export class PlaythroughController {
  constructor(private readonly playthroughService: PlaythroughService) {}

  @Post('new')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(RequireAuthGuard, CsrfGuard)
  @ApiOperation({
    summary: '开始新游戏',
    description: '在 sortOrder 最小地点创建 active playthrough（version=1）并写入初始 checkpoint。',
  })
  @ApiCreatedResponse({ type: PlaythroughStateDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: '请求参数校验失败（VALIDATION_FAILED）',
  })
  @ApiResponse({
    status: 401,
    type: ErrorResponseDto,
    description: '未认证（UNAUTHENTICATED）',
  })
  @ApiResponse({
    status: 403,
    type: ErrorResponseDto,
    description: 'CSRF 校验失败（CSRF_INVALID）',
  })
  @ApiResponse({
    status: 409,
    type: ErrorResponseDto,
    description: '已有进行中的游戏（ACTIVE_PLAYTHROUGH_EXISTS）',
  })
  @ApiResponse({
    status: 500,
    type: ErrorResponseDto,
    description: '数据完整性错误（DATA_INTEGRITY_ERROR）',
  })
  createNew(
    @CurrentUser() user: SessionUser,
  ): Promise<PlaythroughStateDto> {
    return this.playthroughService.createNew(user.id);
  }

  @Get('current')
  @UseGuards(RequireAuthGuard)
  @ApiOperation({
    summary: '获取当前进度 / 继续游戏',
    description:
      '从 playthrough、playthrough_fragment、playthrough_choice_log 事实源组装；读取最新 checkpoint 做版本与一致性校验。',
  })
  @ApiOkResponse({ type: CurrentPlaythroughResponseDto })
  @ApiResponse({
    status: 401,
    type: ErrorResponseDto,
    description: '未认证（UNAUTHENTICATED）',
  })
  @ApiResponse({
    status: 403,
    type: ErrorResponseDto,
    description: '存档归属不匹配（PLAYTHROUGH_FORBIDDEN）',
  })
  @ApiResponse({
    status: 409,
    type: ErrorResponseDto,
    description:
      '存档/布局兼容失败（SAVE_SCHEMA_UNSUPPORTED / SAVE_CONTENT_INCOMPATIBLE / LAYOUT_INCOMPATIBLE / LAYOUT_SCHEMA_UNSUPPORTED）',
  })
  @ApiResponse({
    status: 500,
    type: ErrorResponseDto,
    description: 'checkpoint 与事实源不一致（DATA_INTEGRITY_ERROR）',
  })
  getCurrent(
    @CurrentUser() user: SessionUser,
  ): Promise<CurrentPlaythroughResponseDto> {
    return this.playthroughService.getCurrent(user.id);
  }

  @Get('current/progress')
  @UseGuards(RequireAuthGuard)
  @ApiOperation({
    summary: '获取当前玩家的进度与碎片图鉴',
    description:
      '基于当前存档（active 优先，否则最近 ended）的事实源返回全量碎片收集状态、各地点当前布局触发区完成状态与到访状态；无存档时返回未收集/未到访骨架。',
  })
  @ApiOkResponse({ type: PlaythroughProgressDto })
  @ApiResponse({
    status: 401,
    type: ErrorResponseDto,
    description: '未认证（UNAUTHENTICATED）',
  })
  @ApiResponse({
    status: 403,
    type: ErrorResponseDto,
    description: '存档归属不匹配（PLAYTHROUGH_FORBIDDEN）',
  })
  @ApiResponse({
    status: 409,
    type: ErrorResponseDto,
    description:
      '存档/布局兼容失败（SAVE_SCHEMA_UNSUPPORTED / SAVE_CONTENT_INCOMPATIBLE / LAYOUT_INCOMPATIBLE / LAYOUT_SCHEMA_UNSUPPORTED）',
  })
  @ApiResponse({
    status: 500,
    type: ErrorResponseDto,
    description: 'checkpoint 与事实源不一致（DATA_INTEGRITY_ERROR）',
  })
  getProgress(
    @CurrentUser() user: SessionUser,
  ): Promise<PlaythroughProgressDto> {
    return this.playthroughService.getProgress(user.id);
  }

  @Post('enter-location')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard, CsrfGuard, PlaythroughOwnershipGuard)
  @ApiOperation({
    summary: '进入地点（漫游态）',
    description:
      '需要 active 且 current_node_id 为空；成功后写入新 checkpoint，重复进入同一地点按幂等无操作返回。',
  })
  @ApiOkResponse({ type: PlaythroughStateDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: '请求参数校验失败（VALIDATION_FAILED）',
  })
  @ApiResponse({
    status: 401,
    type: ErrorResponseDto,
    description: '未认证（UNAUTHENTICATED）',
  })
  @ApiResponse({
    status: 403,
    type: ErrorResponseDto,
    description: 'CSRF 校验失败（CSRF_INVALID）或存档非当前用户（PLAYTHROUGH_FORBIDDEN）',
  })
  @ApiResponse({
    status: 404,
    type: ErrorResponseDto,
    description: '没有进行中的游戏（PLAYTHROUGH_NOT_FOUND）或地点不存在（LOCATION_NOT_FOUND）',
  })
  @ApiResponse({
    status: 409,
    type: ErrorResponseDto,
    description: '版本冲突（VERSION_CONFLICT）',
  })
  @ApiResponse({
    status: 422,
    type: ErrorResponseDto,
    description: '状态非法（INVALID_STATE）',
  })
  @ApiResponse({
    status: 500,
    type: ErrorResponseDto,
    description: '数据完整性错误（DATA_INTEGRITY_ERROR）',
  })
  enterLocation(
    @CurrentUser() user: SessionUser,
    @Body() dto: EnterLocationDto,
  ): Promise<PlaythroughStateDto> {
    return this.playthroughService.enterLocation(user.id, dto);
  }

  @Post('current/choices')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard, CsrfGuard, PlaythroughOwnershipGuard)
  @ApiOperation({
    summary: '提交当前节点选项',
    description:
      '单事务推进节点、碎片发放、版本 +1、写 choice_log（幂等键/request_hash/response_schema_version）与自动存档。',
  })
  @ApiOkResponse({ type: PlaythroughStateDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: '请求参数校验失败（VALIDATION_FAILED）',
  })
  @ApiResponse({
    status: 401,
    type: ErrorResponseDto,
    description: '未认证（UNAUTHENTICATED）',
  })
  @ApiResponse({
    status: 403,
    type: ErrorResponseDto,
    description: 'CSRF 校验失败（CSRF_INVALID）或存档非当前用户（PLAYTHROUGH_FORBIDDEN）',
  })
  @ApiResponse({
    status: 404,
    type: ErrorResponseDto,
    description:
      '没有进行中的游戏（PLAYTHROUGH_NOT_FOUND）、节点不存在（NODE_NOT_FOUND）或选项不存在（CHOICE_NOT_FOUND）',
  })
  @ApiResponse({
    status: 409,
    type: ErrorResponseDto,
    description:
      '版本冲突（VERSION_CONFLICT）、幂等键同键异体（IDEMPOTENCY_CONFLICT）或幂等响应版本不受支持（IDEMPOTENCY_RESPONSE_UNSUPPORTED）',
  })
  @ApiResponse({
    status: 422,
    type: ErrorResponseDto,
    description:
      '状态非法（INVALID_STATE）、非法选项（ILLEGAL_CHOICE）、前置条件不满足（PREREQUISITE_NOT_MET）或重复消耗节点（NODE_ALREADY_CONSUMED）',
  })
  @ApiResponse({
    status: 500,
    type: ErrorResponseDto,
    description: '数据完整性错误（DATA_INTEGRITY_ERROR）',
  })
  submitChoice(
    @CurrentUser() user: SessionUser,
    @Body() dto: SubmitChoiceDto,
  ): Promise<PlaythroughStateDto> {
    return this.playthroughService.submitChoice(user.id, dto);
  }
}
