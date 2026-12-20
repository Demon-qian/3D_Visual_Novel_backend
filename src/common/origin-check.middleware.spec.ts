import { HttpStatus } from '@nestjs/common';
import { DomainException } from './domain.exception';
import {
  createOriginCheckMiddleware,
  normalizeOrigin,
  normalizeOriginList,
} from './origin-check.middleware';

function run(
  headers: Record<string, string>,
  method = 'POST',
  options: { requireOrigin?: boolean; allowed?: string[] } = {},
): { next: jest.Mock; res: { setHeader: jest.Mock } } {
  const middleware = createOriginCheckMiddleware(
    options.allowed ?? ['http://localhost:5173'],
    options.requireOrigin === undefined
      ? {}
      : { requireOrigin: options.requireOrigin },
  );
  const next = jest.fn();
  const res = { setHeader: jest.fn() };
  middleware(
    { method, headers } as never,
    res as never,
    next,
  );
  return { next, res };
}

function expectOriginRejected(
  headers: Record<string, string>,
  method = 'POST',
  options: { requireOrigin?: boolean } = {},
): void {
  const res = { setHeader: jest.fn() };
  try {
    const middleware = createOriginCheckMiddleware(['http://localhost:5173'], options);
    const next = jest.fn();
    middleware({ method, headers } as never, res as never, next);
    throw new Error('expected ORIGIN_FORBIDDEN');
  } catch (error) {
    expect(error).toBeInstanceOf(DomainException);
    expect((error as DomainException).code).toBe('ORIGIN_FORBIDDEN');
    expect((error as DomainException).getStatus()).toBe(HttpStatus.FORBIDDEN);
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(res.setHeader).toHaveBeenCalledWith('Vary', 'Origin');
  }
}

describe('origin check middleware', () => {
  it('normalizes the CORS_ORIGIN list', () => {
    expect(normalizeOriginList(' http://a.test , http://b.test ,')).toEqual([
      'http://a.test',
      'http://b.test',
    ]);
    expect(
      normalizeOriginList(
        'HTTP://LocalHost:5173/, https://Example.COM:443, http://b.test:80/',
      ),
    ).toEqual([
      'http://localhost:5173',
      'https://example.com',
      'http://b.test',
    ]);
    expect(normalizeOrigin('not-a-url')).toBe('not-a-url');
  });

  it('accepts a trailing-slash allow-list entry against a browser Origin header', () => {
    expect(
      run(
        { origin: 'http://localhost:5173' },
        'POST',
        { allowed: ['http://localhost:5173/'] },
      ).next,
    ).toHaveBeenCalledTimes(1);
    expect(
      run(
        { origin: 'http://LOCALHOST:5173' },
        'POST',
        { allowed: ['http://localhost:5173/'] },
      ).next,
    ).toHaveBeenCalledTimes(1);
    expect(
      run(
        { origin: 'https://example.com' },
        'POST',
        { allowed: ['https://EXAMPLE.com:443/'] },
      ).next,
    ).toHaveBeenCalledTimes(1);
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

  it('rejects requests without Origin and Referer when requireOrigin is enabled (login)', () => {
    expectOriginRejected({}, 'POST', { requireOrigin: true });
    expect(
      run({ origin: 'http://localhost:5173' }, 'POST', { requireOrigin: true }).next,
    ).toHaveBeenCalledTimes(1);
    expect(
      run({ referer: 'http://localhost:5173/login' }, 'POST', { requireOrigin: true })
        .next,
    ).toHaveBeenCalledTimes(1);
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
