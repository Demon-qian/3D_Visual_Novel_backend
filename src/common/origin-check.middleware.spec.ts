import { HttpStatus } from '@nestjs/common';
import { DomainException } from './domain.exception';
import {
  createOriginCheckMiddleware,
  normalizeOriginList,
} from './origin-check.middleware';

function run(headers: Record<string, string>, method = 'POST'): {
  next: jest.Mock;
} {
  const middleware = createOriginCheckMiddleware(['http://localhost:5173']);
  const next = jest.fn();
  middleware(
    { method, headers } as never,
    {} as never,
    next,
  );
  return { next };
}

function expectOriginRejected(headers: Record<string, string>, method = 'POST'): void {
  try {
    run(headers, method);
    throw new Error('expected ORIGIN_FORBIDDEN');
  } catch (error) {
    expect(error).toBeInstanceOf(DomainException);
    expect((error as DomainException).code).toBe('ORIGIN_FORBIDDEN');
    expect((error as DomainException).getStatus()).toBe(HttpStatus.FORBIDDEN);
  }
}

describe('origin check middleware', () => {
  it('normalizes the CORS_ORIGIN list', () => {
    expect(normalizeOriginList(' http://a.test , http://b.test ,')).toEqual([
      'http://a.test',
      'http://b.test',
    ]);
  });

  it('accepts write requests whose Origin is in the allow-list', () => {
    expect(run({ origin: 'http://localhost:5173' }).next).toHaveBeenCalledTimes(1);
  });

  it('accepts write requests whose Referer origin is in the allow-list', () => {
    expect(
      run({ referer: 'http://localhost:5173/lobby?x=1' }).next,
    ).toHaveBeenCalledTimes(1);
  });

  it('accepts requests without Origin and Referer (CSRF layer still applies)', () => {
    expect(run({}).next).toHaveBeenCalledTimes(1);
  });

  it('ignores safe methods regardless of Origin', () => {
    expect(run({ origin: 'https://evil.example' }, 'GET').next).toHaveBeenCalledTimes(1);
    expect(
      run({ origin: 'https://evil.example' }, 'OPTIONS').next,
    ).toHaveBeenCalledTimes(1);
  });

  it('rejects foreign or null Origin, foreign Referer and malformed Referer', () => {
    expectOriginRejected({ origin: 'https://evil.example' });
    expectOriginRejected({ origin: 'null' });
    expectOriginRejected({ referer: 'https://evil.example/page' });
    expectOriginRejected({ referer: 'not-a-url' });
  });

  it('prefers Origin over Referer when both are present', () => {
    expectOriginRejected({
      origin: 'https://evil.example',
      referer: 'http://localhost:5173/',
    });
    expect(
      run({
        origin: 'http://localhost:5173',
        referer: 'https://evil.example/',
      }).next,
    ).toHaveBeenCalledTimes(1);
  });
});
