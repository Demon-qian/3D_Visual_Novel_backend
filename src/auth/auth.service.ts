import { randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { DomainException } from '../common/domain.exception';
import { APP_ENV } from '../config/app-config.module';
import type { Env } from '../config/env';
import { AuthRepository } from './auth.repository';
import { LoginRateLimiter } from './login-rate-limiter.service';
import { SessionTokenService } from './session-token.service';

export interface SessionUser {
  id: string;
  username: string;
  displayName: string | null;
}

export interface SessionResponse {
  authenticated: boolean;
  user: SessionUser | null;
}

export interface LoginResult {
  user: SessionUser;
  sessionToken: string;
  csrfToken: string;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly repository: AuthRepository,
    private readonly tokenService: SessionTokenService,
    private readonly rateLimiter: LoginRateLimiter,
    @Inject(APP_ENV) private readonly env: Env,
  ) {}

  async login(
    username: string,
    password: string,
    clientIp: string,
  ): Promise<LoginResult> {
    const rateKey = `${clientIp}|${username.toLowerCase()}`;
    this.rateLimiter.assertAllowed(rateKey);
    const user = await this.repository.findByUsernameWithPassword(username);
    const passwordValid =
      user !== null && (await bcrypt.compare(password, user.passwordHash));
    if (!user || !passwordValid) {
      this.rateLimiter.recordFailure(rateKey);
      throw new DomainException(
        HttpStatus.UNAUTHORIZED,
        'INVALID_CREDENTIALS',
        '用户名或密码错误',
      );
    }
    this.rateLimiter.recordSuccess(rateKey);
    if (bcrypt.getRounds(user.passwordHash) < this.env.PASSWORD_HASH_ROUNDS) {
      const upgradedHash = await bcrypt.hash(
        password,
        this.env.PASSWORD_HASH_ROUNDS,
      );
      await this.repository.updatePasswordHash(user.id, upgradedHash);
    }
    return {
      user: this.toSessionUser(user),
      sessionToken: this.tokenService.sign(user.id),
      csrfToken: randomBytes(32).toString('base64url'),
    };
  }

  async getSession(token: string | undefined): Promise<SessionResponse> {
    if (!token) {
      return { authenticated: false, user: null };
    }
    const user = await this.getUserFromSessionToken(token);
    return user
      ? { authenticated: true, user }
      : { authenticated: false, user: null };
  }

  async getUserFromSessionToken(token: string): Promise<SessionUser | null> {
    const payload = this.tokenService.verify(token);
    if (!payload) {
      return null;
    }
    const user = await this.repository.findById(payload.userId);
    return user ? this.toSessionUser(user) : null;
  }

  private toSessionUser(user: {
    id: string;
    username: string;
    displayName: string | null;
  }): SessionUser {
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
    };
  }
}
