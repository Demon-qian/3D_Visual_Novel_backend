import { EnvValidationError, validateEnv } from './env';

const baseEnv: Record<string, string> = {
  NODE_ENV: 'development',
  PORT: '3000',
  CORS_ORIGIN: 'http://localhost:5173',
  DB_HOST: '127.0.0.1',
  DB_PORT: '3308',
  DB_USERNAME: 'vn_app',
  DB_PASSWORD: '',
  DB_DATABASE: 'vn_game',
  DB_TEST_DATABASE: 'vn_game_test',
  DB_SYNCHRONIZE: 'false',
};

describe('validateEnv', () => {
  it('parses valid environment values', () => {
    const env = validateEnv(baseEnv);

    expect(env.PORT).toBe(3000);
    expect(env.DB_PORT).toBe(3308);
    expect(env.DB_SYNCHRONIZE).toBe('false');
    expect(env.NODE_ENV).toBe('development');
  });

  it('defaults NODE_ENV to development', () => {
    const env = validateEnv({ ...baseEnv, NODE_ENV: undefined });

    expect(env.NODE_ENV).toBe('development');
  });

  it.each(['abc', '3000.5', '0', '65536', '', '  '])('rejects invalid PORT %p', (port) => {
    expect(() => validateEnv({ ...baseEnv, PORT: port })).toThrow(EnvValidationError);
  });

  it('rejects DB_SYNCHRONIZE=true', () => {
    expect(() => validateEnv({ ...baseEnv, DB_SYNCHRONIZE: 'true' })).toThrow(
      /DB_SYNCHRONIZE: 必须为 false/,
    );
  });

  it('rejects invalid CORS_ORIGIN', () => {
    expect(() => validateEnv({ ...baseEnv, CORS_ORIGIN: 'not-a-url' })).toThrow(EnvValidationError);
  });

  it('rejects wildcard CORS_ORIGIN', () => {
    expect(() => validateEnv({ ...baseEnv, CORS_ORIGIN: 'https://*.example.com' })).toThrow(
      /CORS_ORIGIN: .*不能包含通配符/,
    );
  });

  it('allows empty DB_PASSWORD only outside production', () => {
    expect(validateEnv({ ...baseEnv, DB_PASSWORD: '' }).DB_PASSWORD).toBe('');
  });

  it('requires non-empty DB_PASSWORD in production', () => {
    expect(() =>
      validateEnv({ ...baseEnv, NODE_ENV: 'production', DB_PASSWORD: '' }),
    ).toThrow(/DB_PASSWORD: 生产环境不能为空/);
  });

  it('accepts production configuration with password and non-wildcard CORS origin', () => {
    const env = validateEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      DB_PASSWORD: 'strong-password',
      CORS_ORIGIN: 'https://game.example.com',
    });

    expect(env.NODE_ENV).toBe('production');
  });

  it('reports the missing or invalid field name clearly', () => {
    expect(() => validateEnv({ ...baseEnv, PORT: 'oops' })).toThrow(/PORT: 必须是 1-65535 的整数/);
  });

  it('defaults PASSWORD_HASH_ROUNDS to 12 and accepts 10-14', () => {
    expect(validateEnv(baseEnv).PASSWORD_HASH_ROUNDS).toBe(12);
    expect(
      validateEnv({ ...baseEnv, PASSWORD_HASH_ROUNDS: '10' }).PASSWORD_HASH_ROUNDS,
    ).toBe(10);
    expect(
      validateEnv({ ...baseEnv, PASSWORD_HASH_ROUNDS: '14' }).PASSWORD_HASH_ROUNDS,
    ).toBe(14);
  });

  it.each(['9', '15', '12.5', 'abc', ''])(
    'rejects invalid PASSWORD_HASH_ROUNDS %p',
    (rounds) => {
      expect(() =>
        validateEnv({ ...baseEnv, PASSWORD_HASH_ROUNDS: rounds }),
      ).toThrow(/PASSWORD_HASH_ROUNDS/);
    },
  );

  it('has safe defaults for seed and test-db guard settings', () => {
    const env = validateEnv(baseEnv);

    expect(env.SEED_DEMO_ACCOUNT).toBeUndefined();
    expect(env.SEED_DEMO_PASSWORD).toBeUndefined();
    expect(env.ALLOW_TEST_DB_TRUNCATE).toBe('false');
  });

  it('validates SEED_DEMO_ACCOUNT, SEED_DEMO_PASSWORD and production guard', () => {
    expect(validateEnv({ ...baseEnv, SEED_DEMO_ACCOUNT: 'false' }).SEED_DEMO_ACCOUNT).toBe('false');
    expect(
      validateEnv({ ...baseEnv, SEED_DEMO_PASSWORD: 'VnDemo@2026' }).SEED_DEMO_PASSWORD,
    ).toBe('VnDemo@2026');
    expect(() => validateEnv({ ...baseEnv, SEED_DEMO_ACCOUNT: 'yes' })).toThrow(
      /SEED_DEMO_ACCOUNT/,
    );
    expect(() => validateEnv({ ...baseEnv, SEED_DEMO_PASSWORD: 'short' })).toThrow(
      /SEED_DEMO_PASSWORD/,
    );
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DB_PASSWORD: 'strong-password',
        CORS_ORIGIN: 'https://game.example.com',
        SEED_DEMO_ACCOUNT: 'true',
      }),
    ).toThrow(/SEED_DEMO_ACCOUNT: 生产环境禁止启用演示账号/);
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DB_PASSWORD: 'strong-password',
        CORS_ORIGIN: 'https://game.example.com',
        SEED_DEMO_ACCOUNT: 'false',
      }),
    ).not.toThrow();
    expect(validateEnv({ ...baseEnv, ALLOW_TEST_DB_TRUNCATE: 'true' }).ALLOW_TEST_DB_TRUNCATE).toBe(
      'true',
    );
    expect(() => validateEnv({ ...baseEnv, ALLOW_TEST_DB_TRUNCATE: 'yes' })).toThrow(
      /ALLOW_TEST_DB_TRUNCATE/,
    );
  });
});
