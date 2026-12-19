import { DomainException } from '../common/domain.exception';
import { LoginRateLimiter } from './login-rate-limiter.service';

describe('LoginRateLimiter', () => {
  it('reserves attempts before async work and blocks after five failures with backoff', () => {
    const limiter = new LoginRateLimiter();
    const key = '127.0.0.1|demo_player';
    const now = 1_000_000;

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(() => limiter.beginAttempt(key, now)).not.toThrow();
      limiter.recordFailure(key, now);
    }
    expect(() => limiter.beginAttempt(key, now)).toThrow(DomainException);
    try {
      limiter.beginAttempt(key, now);
    } catch (error) {
      expect((error as DomainException).code).toBe('TOO_MANY_ATTEMPTS');
      expect((error as DomainException).getStatus()).toBe(429);
    }

    expect(() => limiter.beginAttempt(key, now + 1_001)).not.toThrow();
    limiter.recordFailure(key, now + 1_001);
    expect(() => limiter.beginAttempt(key, now + 1_001)).toThrow(DomainException);
    expect(() => limiter.beginAttempt(key, now + 3_002)).not.toThrow();
  });

  it('counts concurrent in-flight attempts before they resolve', () => {
    const limiter = new LoginRateLimiter();
    const key = '127.0.0.1|demo_player';

    for (let attempt = 0; attempt < 5; attempt += 1) {
      expect(() => limiter.beginAttempt(key)).not.toThrow();
    }
    expect(() => limiter.beginAttempt(key)).toThrow(DomainException);

    limiter.recordSuccess(key);
    expect(() => limiter.beginAttempt(key)).not.toThrow();
  });

  it('resets the failure counter on successful login and releases unexpected attempts', () => {
    const limiter = new LoginRateLimiter();
    const key = '127.0.0.1|demo_player';

    for (let attempt = 0; attempt < 4; attempt += 1) {
      limiter.beginAttempt(key);
      limiter.recordFailure(key);
    }
    limiter.beginAttempt(key);
    limiter.recordSuccess(key);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      limiter.beginAttempt(key);
      limiter.recordFailure(key);
    }
    expect(() => limiter.beginAttempt(key)).not.toThrow();

    limiter.beginAttempt('127.0.0.1|release');
    limiter.releaseAttempt('127.0.0.1|release');
    expect(() => limiter.beginAttempt('127.0.0.1|release')).not.toThrow();
  });

  it('prunes stale entries and keeps a hard cap on tracked keys', () => {
    const limiter = new LoginRateLimiter();
    const staleKey = '127.0.0.1|stale';
    limiter.beginAttempt(staleKey, 1_000);
    expect(() => limiter.beginAttempt(staleKey, 1_000 + 15 * 60_000 + 1)).not.toThrow();

    for (let index = 0; index < 1_001; index += 1) {
      expect(() => limiter.beginAttempt(`127.0.0.1|user-${index}`, 2_000)).not.toThrow();
    }
  });
});
