import { DomainException } from '../common/domain.exception';
import { LoginRateLimiter } from './login-rate-limiter.service';

describe('LoginRateLimiter', () => {
  it('blocks after five consecutive failures with progressive backoff', () => {
    const limiter = new LoginRateLimiter();
    const key = '127.0.0.1|demo_player';
    const now = 1_000_000;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      limiter.recordFailure(key, now);
      expect(() => limiter.assertAllowed(key, now)).not.toThrow();
    }
    limiter.recordFailure(key, now);
    expect(() => limiter.assertAllowed(key, now)).toThrow(DomainException);
    try {
      limiter.assertAllowed(key, now);
    } catch (error) {
      expect((error as DomainException).code).toBe('TOO_MANY_ATTEMPTS');
      expect((error as DomainException).getStatus()).toBe(429);
    }

    expect(() => limiter.assertAllowed(key, now + 1_001)).not.toThrow();
    limiter.recordFailure(key, now + 1_001);
    expect(() => limiter.assertAllowed(key, now + 1_001)).toThrow(DomainException);
    expect(() => limiter.assertAllowed(key, now + 3_002)).not.toThrow();
  });

  it('resets the failure counter on successful login', () => {
    const limiter = new LoginRateLimiter();
    const key = '127.0.0.1|demo_player';

    for (let attempt = 0; attempt < 4; attempt += 1) {
      limiter.recordFailure(key);
    }
    limiter.recordSuccess(key);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      limiter.recordFailure(key);
    }
    expect(() => limiter.assertAllowed(key)).not.toThrow();
  });
});
