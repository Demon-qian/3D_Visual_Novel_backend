import { HttpStatus, Injectable } from '@nestjs/common';
import { DomainException } from '../common/domain.exception';

interface AttemptEntry {
  failures: number;
  blockedUntil: number;
  updatedAt: number;
}

const MAX_FAILURES_BEFORE_BLOCK = 5;
const BASE_DELAY_MS = 1_000;
const MAX_DELAY_MS = 60_000;
const ENTRY_TTL_MS = 15 * 60_000;
const MAX_TRACKED_KEYS = 1_000;

/**
 * 进程内登录限流：按来源 IP + 用户名计数，连续失败后逐步退避（不落库）。
 */
@Injectable()
export class LoginRateLimiter {
  private readonly attempts = new Map<string, AttemptEntry>();

  assertAllowed(key: string, now: number = Date.now()): void {
    this.prune(now);
    const entry = this.attempts.get(key);
    if (entry && entry.blockedUntil > now) {
      throw new DomainException(
        HttpStatus.TOO_MANY_REQUESTS,
        'TOO_MANY_ATTEMPTS',
        '登录尝试过于频繁，请稍后再试',
      );
    }
  }

  recordFailure(key: string, now: number = Date.now()): void {
    const existing = this.attempts.get(key);
    const entry: AttemptEntry = existing ?? {
      failures: 0,
      blockedUntil: 0,
      updatedAt: now,
    };
    entry.failures += 1;
    entry.updatedAt = now;
    if (entry.failures >= MAX_FAILURES_BEFORE_BLOCK) {
      const exponent = entry.failures - MAX_FAILURES_BEFORE_BLOCK;
      const delay = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** exponent);
      entry.blockedUntil = now + delay;
    }
    this.attempts.set(key, entry);
  }

  recordSuccess(key: string): void {
    this.attempts.delete(key);
  }

  private prune(now: number): void {
    if (this.attempts.size <= MAX_TRACKED_KEYS) {
      return;
    }
    for (const [key, entry] of this.attempts) {
      if (now - entry.updatedAt > ENTRY_TTL_MS) {
        this.attempts.delete(key);
      }
    }
  }
}
