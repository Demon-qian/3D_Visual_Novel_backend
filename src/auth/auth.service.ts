import { randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { DomainException } from '../common/domain.exception';
import { APP_ENV } from '../config/app-config.module';
import type { Env } from '../config/env';
import { AuthRepository } from './auth.repository';
import { LoginRateLimiter } from './login-rate-limiter.service';
import { SessionTokenService } from './session-token.service';

// 用户不存在时也执行一次固定 cost 的 bcrypt 比较，避免通过响应时间枚举用户名。
const DUMMY_PASSWORD_HASH =
  '$2b$12$xpkZOldguM0UU7FclpxoKOAHowZ4IDJZYnPjjv/H4vZOWzHhok2Uy';

export interface SessionUser {
  id: string;
  username: string;
  displayName: string | null;
}

export interface SessionResponse {
  authenticated: boolean;
  user: SessionUser | null;
  csrfCookieName: string;
}

export interface LoginResult {
  user: SessionUser;
  sessionToken: string;
  csrfToken: string;
}

export function normalizeUsername(username: string): string {
  return username.trim().normalize('NFKC').toLowerCase();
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
    const normalizedUsername = normalizeUsername(username);
    const rateKey = `${clientIp}|${normalizedUsername}`;
    this.rateLimiter.beginAttempt(rateKey);
    let attemptResolved = false;
    try {
      const user = await this.repository.findByUsernameWithPassword(
        normalizedUsername,
      );
      const passwordHash = user?.passwordHash ?? DUMMY_PASSWORD_HASH;
      const passwordValid = await bcrypt.compare(password, passwordHash);
      if (!user || !passwordValid) {
        this.rateLimiter.recordFailure(rateKey);
        attemptResolved = true;
        throw new DomainException(
          HttpStatus.UNAUTHORIZED,
          'INVALID_CREDENTIALS',
          '用户名或密码错误',
        );
      }
      this.rateLimiter.recordSuccess(rateKey);
      attemptResolved = true;
      if (bcrypt.getRounds(user.passwordHash) < this.env.PASSWORD_HASH_ROUNDS) {
        const upgradedHash = await bcrypt.hash(
          password,
          this.env.PASSWORD_HASH_ROUNDS,
        );
        await this.repository.updatePasswordHash(user.id, upgradedHash);
      }
      const csrfToken = randomBytes(32).toString('base64url');
      return {
        user: this.toSessionUser(user),
        sessionToken: this.tokenService.sign(user.id, Date.now(), csrfToken),
        csrfToken,
      };
    } catch (error) {
      if (!attemptResolved) {
        this.rateLimiter.releaseAttempt(rateKey);
      }
      throw error;
    }
  }

  async getSession(token: string | undefined): Promise<SessionResponse> {
    if (!token) {
      return {
        authenticated: false,
        user: null,
        csrfCookieName: this.env.CSRF_COOKIE_NAME,
      };
    }
    const user = await this.getUserFromSessionToken(token);
    return {
      authenticated: user !== null,
      user,
      csrfCookieName: this.env.CSRF_COOKIE_NAME,
    };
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
