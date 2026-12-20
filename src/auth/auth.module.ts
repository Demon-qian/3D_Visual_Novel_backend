import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthController } from './auth.controller';
import { AuthRepository } from './auth.repository';
import { AuthService } from './auth.service';
import { CsrfGuard } from './csrf.guard';
import { UserEntity } from './entities/user.entity';
import { LoginRateLimiter } from './login-rate-limiter.service';
import { RequireAuthGuard } from './require-auth.guard';
import { SessionTokenService } from './session-token.service';

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity])],
  controllers: [AuthController],
  providers: [
    AuthRepository,
    AuthService,
    SessionTokenService,
    LoginRateLimiter,
    CsrfGuard,
    RequireAuthGuard,
  ],
  exports: [AuthService, SessionTokenService, CsrfGuard, RequireAuthGuard],
})
export class AuthModule {}
