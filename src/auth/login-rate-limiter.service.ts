import { HttpStatus, Injectable } from '@nestjs/common';
import { DomainException } from '../common/domain.exception';

interface AttemptEntry {
  failures: number;
  pending: number;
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
 * beginAttempt 会在异步 DB/bcrypt 之前预占一次尝试，避免并发请求绕过窗口计数。
 */
@Injectable()
export class LoginRateLimiter {
  private readonly attempts = new Map<string, AttemptEntry>();

  beginAttempt(key: string, now: number = Date.now()): void {
    this.prune(now);
    const entry = this.attempts.get(key) ?? {
      failures: 0,
      pending: 0,
      blockedUntil: 0,
      updatedAt: now,
    };
    if (
      entry.blockedUntil > now ||
      entry.pending >= MAX_FAILURES_BEFORE_BLOCK
    ) {
      throw new DomainException(
        HttpStatus.TOO_MANY_REQUESTS,
        'TOO_MANY_ATTEMPTS',
        '登录尝试过于频繁，请稍后再试',
      );
    }
    entry.pending += 1;
    entry.updatedAt = now;
    this.attempts.set(key, entry);
  }

  recordFailure(key: string, now: number = Date.now()): void {
    const existing = this.attempts.get(key);
    const entry: AttemptEntry = existing ?? {
      failures: 0,
      pending: 0,
      blockedUntil: 0,
      updatedAt: now,
    };
    entry.pending = Math.max(0, entry.pending - 1);
    entry.failures += 1;
    entry.updatedAt = now;
    if (entry.failures >= MAX_FAILURES_BEFORE_BLOCK) {
      const exponent = entry.failures - MAX_FAILURES_BEFORE_BLOCK;
      const delay = Math.min(MAX_DELAY_MS, BASE_DELAY_MS * 2 ** exponent);
      entry.blockedUntil = now + delay;
    }
    this.attempts.set(key, entry);
  }

  recordSuccess(key: string, now: number = Date.now()): void {
    const entry = this.attempts.get(key);
    if (!entry) {
      return;
    }
    entry.pending = Math.max(0, entry.pending - 1);
    entry.failures = 0;
    entry.updatedAt = now;
    if (entry.pending === 0) {
      this.attempts.delete(key);
    } else {
      this.attempts.set(key, entry);
    }
  }

  releaseAttempt(key: string, now: number = Date.now()): void {
    const entry = this.attempts.get(key);
    if (!entry) {
      return;
    }
    entry.pending = Math.max(0, entry.pending - 1);
    entry.updatedAt = now;
    if (entry.pending === 0 && entry.failures === 0) {
      this.attempts.delete(key);
    } else {
      this.attempts.set(key, entry);
    }
  }

  private prune(now: number): void {
    for (const [key, entry] of this.attempts) {
      if (now - entry.updatedAt > ENTRY_TTL_MS) {
        this.attempts.delete(key);
      }
    }
    if (this.attempts.size <= MAX_TRACKED_KEYS) {
      return;
    }
    const oldestFirst = [...this.attempts.entries()].sort(
      (left, right) => left[1].updatedAt - right[1].updatedAt,
    );
    for (const [key] of oldestFirst.slice(
      0,
      this.attempts.size - MAX_TRACKED_KEYS,
    )) {
      this.attempts.delete(key);
    }
  }
}
