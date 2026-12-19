import { validateEnv } from '../../config/env';
import { assertSafeTestDatabase } from './test-database';

const baseRaw = {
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
  SESSION_SECRET: 'sQ7vP2mX9cR4tL8wN3yB6hK1zF5jD0aE',
};

describe('assertSafeTestDatabase', () => {
  it('accepts the default vn_game_test database in test env', () => {
    expect(() => assertSafeTestDatabase(validateEnv(baseRaw))).not.toThrow();
  });

  it('rejects production environment', () => {
    const env = validateEnv({
      ...baseRaw,
      NODE_ENV: 'production',
      DB_PASSWORD: 'strong-password',
      SEED_DEMO_ACCOUNT: 'false',
    });

    expect(() => assertSafeTestDatabase(env)).toThrow(/生产环境禁止/);
  });

  it('rejects DB_TEST_DATABASE equal to DB_DATABASE', () => {
    const env = validateEnv({ ...baseRaw, DB_TEST_DATABASE: 'vn_game' });

    expect(() => assertSafeTestDatabase(env)).toThrow(
      /DB_TEST_DATABASE 不能与 DB_DATABASE 相同/,
    );
  });

  it('rejects non-_test database unless ALLOW_TEST_DB_TRUNCATE=true', () => {
    const unsafe = validateEnv({ ...baseRaw, DB_TEST_DATABASE: 'vn_scratch' });
    expect(() => assertSafeTestDatabase(unsafe)).toThrow(/_test/);

    const allowed = validateEnv({
      ...baseRaw,
      DB_TEST_DATABASE: 'vn_scratch',
      ALLOW_TEST_DB_TRUNCATE: 'true',
    });
    expect(() => assertSafeTestDatabase(allowed)).not.toThrow();
  });
});
