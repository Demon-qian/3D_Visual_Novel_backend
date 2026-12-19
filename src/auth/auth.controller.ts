import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ErrorResponseDto } from '../common/error-response.dto';
import { APP_ENV } from '../config/app-config.module';
import { SESSION_COOKIE_NAME, type Env } from '../config/env';
import { AuthService, type SessionResponse } from './auth.service';
import {
  clearAuthCookies,
  parseCookies,
  setAuthCookies,
} from './cookie-utils';
import { CsrfGuard } from './csrf.guard';
import { LoginDto } from './dto/login.dto';
import { SessionResponseDto } from './dto/session.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: '登录',
    description: '校验 bcrypt 密码后签发 HttpOnly 会话 Cookie 与双提交 CSRF Cookie。',
  })
  @ApiOkResponse({ type: SessionResponseDto })
  @ApiBadRequestResponse({
    type: ErrorResponseDto,
    description: '请求参数校验失败（VALIDATION_FAILED）',
  })
  @ApiResponse({
    status: 401,
    type: ErrorResponseDto,
    description: '用户名或密码错误（INVALID_CREDENTIALS）',
  })
  @ApiResponse({
    status: 429,
    type: ErrorResponseDto,
    description: '登录尝试过于频繁（TOO_MANY_ATTEMPTS）',
  })
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionResponseDto> {
    const clientIp = req.ip ?? 'unknown';
    const result = await this.authService.login(
      dto.username,
      dto.password,
      clientIp,
    );
    setAuthCookies(res, {
      env: this.env,
      sessionToken: result.sessionToken,
      csrfToken: result.csrfToken,
    });
    return {
      authenticated: true,
      user: result.user,
      csrfCookieName: this.env.CSRF_COOKIE_NAME,
    };
  }

  @Get('session')
  @ApiOperation({ summary: '当前会话' })
  @ApiOkResponse({ type: SessionResponseDto })
  async getSession(@Req() req: Request): Promise<SessionResponseDto> {
    const token = parseCookies(req.headers.cookie)[SESSION_COOKIE_NAME];
    const session: SessionResponse = await this.authService.getSession(token);
    return session;
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(CsrfGuard)
  @ApiOperation({ summary: '登出', description: '校验 CSRF 后清除会话与 CSRF Cookie。' })
  @ApiNoContentResponse({ description: '已登出' })
  @ApiResponse({
    status: 403,
    type: ErrorResponseDto,
    description: 'CSRF 校验失败（CSRF_INVALID）',
  })
  logout(@Res({ passthrough: true }) res: Response): void {
    clearAuthCookies(res, this.env);
  }
}
