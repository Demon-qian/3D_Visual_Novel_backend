import { validateEnv, type Env } from '../config/env';
import { SessionTokenService } from './session-token.service';

function buildEnv(overrides: Record<string, string> = {}): Env {
  return validateEnv({
    NODE_ENV: 'test',
    PORT: '3000',
    CORS_ORIGIN: 'http://localhost:5173',
    DB_HOST: '127.0.0.1',
    DB_PORT: '3308',
    DB_USERNAME: 'vn_app',
    DB_PASSWORD: '',
    DB_DATABASE: 'vn_game',
    DB_TEST_DATABASE: 'vn_game_test',
    DB_SYNCHRONIZE: 'false',
    SESSION_SECRET: 'a'.repeat(32),
    SESSION_TTL_SECONDS: '300',
    ...overrides,
  });
}

describe('SessionTokenService', () => {
  it('signs and verifies a session token', () => {
    const service = new SessionTokenService(buildEnv());
    const now = 1_700_000_000_000;
    const token = service.sign('42', now);

    expect(service.verify(token, now)).toEqual({
      userId: '42',
      expiresAt: Math.floor(now / 1000) + 300,
    });
  });

  it('round-trips an embedded csrf value and omits it when not provided', () => {
    const service = new SessionTokenService(buildEnv());
    const now = 1_700_000_000_000;

    expect(service.verify(service.sign('42', now, 'csrf-abc'), now)).toEqual({
      userId: '42',
      expiresAt: Math.floor(now / 1000) + 300,
      csrf: 'csrf-abc',
    });
    const legacy = service.verify(service.sign('42', now), now);
    expect(legacy).toEqual({
      userId: '42',
      expiresAt: Math.floor(now / 1000) + 300,
    });
    expect('csrf' in (legacy ?? {})).toBe(false);
  });

  it('rejects expired, tampered or malformed tokens', () => {
    const service = new SessionTokenService(buildEnv());
    const now = 1_700_000_000_000;
    const token = service.sign('42', now);
    const [payload, signature] = token.split('.');

    expect(service.verify(token, now + 300_000)).toBeNull();
    expect(service.verify(`${payload}.x${signature}`, now)).toBeNull();
    expect(service.verify(`${payload}x.${signature}`, now)).toBeNull();
    expect(service.verify('not-a-token', now)).toBeNull();
    expect(service.verify('', now)).toBeNull();
  });

  it('verifies old tokens with SESSION_SECRET_PREVIOUS during rotation', () => {
    const oldSecret = 'a'.repeat(32);
    const newSecret = 'b'.repeat(32);
    const oldService = new SessionTokenService(buildEnv({ SESSION_SECRET: oldSecret }));
    const rotatedService = new SessionTokenService(
      buildEnv({
        SESSION_SECRET: newSecret,
        SESSION_SECRET_PREVIOUS: oldSecret,
      }),
    );
    const now = 1_700_000_000_000;
    const oldToken = oldService.sign('42', now);
    const newToken = rotatedService.sign('42', now);

    expect(rotatedService.verify(oldToken, now)).toMatchObject({ userId: '42' });
    expect(oldService.verify(newToken, now)).toBeNull();
  });
});
