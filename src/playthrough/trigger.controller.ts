import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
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
import { CurrentUser } from '../auth/current-user.decorator';
import { CsrfGuard } from '../auth/csrf.guard';
import { RequireAuthGuard } from '../auth/require-auth.guard';
import type { SessionUser } from '../auth/auth.service';
import { ErrorResponseDto } from '../common/error-response.dto';
import { BusinessIdPipe } from '../common/pipes/business-id.pipe';
import { InteractTriggerDto } from './dto/interact-trigger.dto';
import { PlaythroughStateDto } from './dto/playthrough-response.dto';
import { PlaythroughOwnershipGuard } from './playthrough-ownership.guard';
import { PlaythroughService } from './playthrough.service';

@ApiTags('triggers')
@Controller('triggers')
export class TriggerController {
  constructor(private readonly playthroughService: PlaythroughService) {}

  @Post(':triggerId/interact')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RequireAuthGuard, CsrfGuard, PlaythroughOwnershipGuard)
  @ApiOperation({
    summary: '触发区域交互',
    description:
      '未消耗触发区从漫游态进入入口节点并自动存档；已消耗区域只读返回固定完成节点，不改状态与版本。',
  })
  @ApiParam({
    name: 'triggerId',
    example: 'zone_library_notice',
    description: '触发区业务 ID（布局 triggerZones[].id）',
  })
  @ApiOkResponse({ type: PlaythroughStateDto })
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
    status: 403,
    type: ErrorResponseDto,
    description: 'CSRF 校验失败（CSRF_INVALID）或存档非当前用户（PLAYTHROUGH_FORBIDDEN）',
  })
  @ApiResponse({
    status: 404,
    type: ErrorResponseDto,
    description: '没有进行中的游戏（PLAYTHROUGH_NOT_FOUND）或触发区不存在（TRIGGER_NOT_FOUND）',
  })
  @ApiResponse({
    status: 409,
    type: ErrorResponseDto,
    description: '版本冲突（VERSION_CONFLICT）',
  })
  @ApiResponse({
    status: 422,
    type: ErrorResponseDto,
    description: '当前正在其他对话中或存档已结束（INVALID_STATE）',
  })
  @ApiResponse({
    status: 500,
    type: ErrorResponseDto,
    description: '数据完整性错误（DATA_INTEGRITY_ERROR）',
  })
  interact(
    @CurrentUser() user: SessionUser,
    @Param('triggerId', BusinessIdPipe) triggerId: string,
    @Body() dto: InteractTriggerDto,
  ): Promise<PlaythroughStateDto> {
    return this.playthroughService.interactTrigger(
      user.id,
      triggerId,
      dto.expectedVersion,
    );
  }
}
