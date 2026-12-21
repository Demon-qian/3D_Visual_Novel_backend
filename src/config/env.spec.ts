import {
  EnvValidationError,
  checkProductionConfig,
  shannonEntropyBitsPerChar,
  validateEnv,
} from './env';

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
  SESSION_SECRET: 'sQ7vP2mX9cR4tL8wN3yB6hK1zF5jD0aE',
};

describe('validateEnv', () => {
  it('parses valid environment values', () => {
    const env = validateEnv(baseEnv);

    expect(env.PORT).toBe(3000);
    expect(env.DB_PORT).toBe(3308);
    expect(env.DB_SYNCHRONIZE).toBe('false');
    expect(env.NODE_ENV).toBe('development');
    expect(env.SESSION_SECRET).toBe(baseEnv.SESSION_SECRET);
    expect(env.SESSION_SECRET_PREVIOUS).toEqual([]);
    expect(env.SESSION_TTL_SECONDS).toBe(604800);
    expect(env.COOKIE_SECURE).toBe(true);
    expect(env.COOKIE_SAMESITE).toBe('Lax');
    expect(env.CSRF_COOKIE_NAME).toBe('vn_csrf');
  });

  it('requires NODE_ENV to be set explicitly (no development default)', () => {
    expect(() => validateEnv({ ...baseEnv, NODE_ENV: undefined })).toThrow(
      /NODE_ENV: 必须显式设置为 development、test 或 production/,
    );
    expect(() => validateEnv({ ...baseEnv, NODE_ENV: 'prod' })).toThrow(/NODE_ENV/);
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

  it('requires SESSION_SECRET with at least 32 characters', () => {
    const withoutSecret = { ...baseEnv };
    delete withoutSecret.SESSION_SECRET;

    expect(() => validateEnv(withoutSecret)).toThrow(/SESSION_SECRET/);
    expect(() => validateEnv({ ...baseEnv, SESSION_SECRET: 'x'.repeat(31) })).toThrow(
      /SESSION_SECRET: 长度至少 32 位/,
    );
    expect(validateEnv({ ...baseEnv, SESSION_SECRET: 'x'.repeat(32) }).SESSION_SECRET).toBe(
      'x'.repeat(32),
    );
  });

  it('rejects placeholder SESSION_SECRET in every environment', () => {
    const placeholder = 'replace-with-at-least-32-characters-random-secret';

    expect(() => validateEnv({ ...baseEnv, SESSION_SECRET: placeholder })).toThrow(
      /SESSION_SECRET: 禁止使用占位值/,
    );
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DB_PASSWORD: 'strong-password',
        SESSION_SECRET: placeholder,
      }),
    ).toThrow(/SESSION_SECRET: 禁止使用占位值/);
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'test',
        SESSION_SECRET: 'dev-only-secret-that-is-long-enough-1234',
      }),
    ).toThrow(/SESSION_SECRET: 禁止使用占位值/);
  });

  it('parses SESSION_SECRET_PREVIOUS and validates each old secret', () => {
    const first = 'a'.repeat(32);
    const second = 'b'.repeat(32);

    expect(
      validateEnv({ ...baseEnv, SESSION_SECRET_PREVIOUS: `${first}, ${second}` })
        .SESSION_SECRET_PREVIOUS,
    ).toEqual([first, second]);
    expect(validateEnv({ ...baseEnv, SESSION_SECRET_PREVIOUS: '  ' }).SESSION_SECRET_PREVIOUS).toEqual(
      [],
    );
    expect(() =>
      validateEnv({ ...baseEnv, SESSION_SECRET_PREVIOUS: `${first},short` }),
    ).toThrow(/SESSION_SECRET_PREVIOUS.*旧密钥长度至少 32 位/);
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DB_PASSWORD: 'strong-password',
        SESSION_SECRET_PREVIOUS: 'replace-with-at-least-32-characters-random-secret',
      }),
    ).toThrow(/SESSION_SECRET_PREVIOUS.*禁止使用占位值/);
  });

  it('defaults and validates SESSION_TTL_SECONDS within 300-2592000', () => {
    expect(validateEnv({ ...baseEnv, SESSION_TTL_SECONDS: '300' }).SESSION_TTL_SECONDS).toBe(300);
    expect(validateEnv({ ...baseEnv, SESSION_TTL_SECONDS: '2592000' }).SESSION_TTL_SECONDS).toBe(
      2592000,
    );
    expect(() => validateEnv({ ...baseEnv, SESSION_TTL_SECONDS: '299' })).toThrow(
      /SESSION_TTL_SECONDS: 必须在 300-2592000 之间/,
    );
    expect(() => validateEnv({ ...baseEnv, SESSION_TTL_SECONDS: '2592001' })).toThrow(
      /SESSION_TTL_SECONDS/,
    );
    expect(() => validateEnv({ ...baseEnv, SESSION_TTL_SECONDS: '12.5' })).toThrow(
      /SESSION_TTL_SECONDS/,
    );
    expect(() => validateEnv({ ...baseEnv, SESSION_TTL_SECONDS: '' })).toThrow(
      /SESSION_TTL_SECONDS/,
    );
  });

  it('parses COOKIE_SECURE and defaults it to true', () => {
    expect(validateEnv({ ...baseEnv, COOKIE_SECURE: 'false' }).COOKIE_SECURE).toBe(false);
    expect(validateEnv({ ...baseEnv, COOKIE_SECURE: 'true' }).COOKIE_SECURE).toBe(true);
    expect(() => validateEnv({ ...baseEnv, COOKIE_SECURE: 'yes' })).toThrow(/COOKIE_SECURE/);
  });

  it('enforces COOKIE_SECURE in production and the SameSite=None rule', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DB_PASSWORD: 'strong-password',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/COOKIE_SECURE: 生产环境必须为 true/);
    expect(() =>
      validateEnv({ ...baseEnv, COOKIE_SECURE: 'false', COOKIE_SAMESITE: 'None' }),
    ).toThrow(/COOKIE_SAMESITE: SameSite=None 时必须同时设置 COOKIE_SECURE=true/);
    expect(
      validateEnv({ ...baseEnv, COOKIE_SECURE: 'true', COOKIE_SAMESITE: 'None' }).COOKIE_SAMESITE,
    ).toBe('None');
    expect(
      validateEnv({ ...baseEnv, COOKIE_SECURE: 'false', COOKIE_SAMESITE: 'Strict' }).COOKIE_SECURE,
    ).toBe(false);
    expect(() => validateEnv({ ...baseEnv, COOKIE_SAMESITE: 'lax' })).toThrow(/COOKIE_SAMESITE/);
  });

  it('validates CSRF_COOKIE_NAME format and forbids the session cookie name', () => {
    expect(
      validateEnv({ ...baseEnv, CSRF_COOKIE_NAME: 'custom-csrf_1' }).CSRF_COOKIE_NAME,
    ).toBe('custom-csrf_1');
    expect(() => validateEnv({ ...baseEnv, CSRF_COOKIE_NAME: 'bad name' })).toThrow(
      /CSRF_COOKIE_NAME/,
    );
    expect(() => validateEnv({ ...baseEnv, CSRF_COOKIE_NAME: '' })).toThrow(/CSRF_COOKIE_NAME/);
    expect(() => validateEnv({ ...baseEnv, CSRF_COOKIE_NAME: 'vn_session' })).toThrow(
      /CSRF_COOKIE_NAME: 不能与会话 Cookie 名 vn_session 相同/,
    );
  });

  it('defaults DB_SSL to false and DB_ALLOW_PUBLIC_KEY_RETRIEVAL to unset', () => {
    const env = validateEnv(baseEnv);

    expect(env.DB_SSL).toBe(false);
    expect(env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL).toBeUndefined();
    expect(
      validateEnv({
        ...baseEnv,
        DB_SSL: 'true',
        DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true',
      }),
    ).toMatchObject({ DB_SSL: true, DB_ALLOW_PUBLIC_KEY_RETRIEVAL: true });
    expect(() => validateEnv({ ...baseEnv, DB_SSL: 'yes' })).toThrow(/DB_SSL/);
    expect(() =>
      validateEnv({ ...baseEnv, DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'yes' }),
    ).toThrow(/DB_ALLOW_PUBLIC_KEY_RETRIEVAL/);
  });

  it('forbids allowPublicKeyRetrieval in production without TLS', () => {
    const productionBase: Record<string, string> = {
      ...baseEnv,
      NODE_ENV: 'production',
      DB_PASSWORD: 'strong-password',
    };

    expect(() =>
      validateEnv({
        ...productionBase,
        DB_SSL: 'false',
        DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true',
      }),
    ).toThrow(/DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 生产环境未启用 TLS/);
    expect(
      validateEnv({
        ...productionBase,
        DB_SSL: 'true',
        DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true',
      }).DB_ALLOW_PUBLIC_KEY_RETRIEVAL,
    ).toBe(true);
    expect(validateEnv(productionBase).DB_ALLOW_PUBLIC_KEY_RETRIEVAL).toBeUndefined();
  });

  it('defaults TRUST_PROXY to false and only accepts explicit topologies or hop counts', () => {
    expect(validateEnv(baseEnv).TRUST_PROXY).toBe(false);
    expect(validateEnv({ ...baseEnv, TRUST_PROXY: 'loopback' }).TRUST_PROXY).toBe(
      'loopback',
    );
    expect(
      validateEnv({ ...baseEnv, TRUST_PROXY: 'uniquelocal' }).TRUST_PROXY,
    ).toBe('uniquelocal');
    expect(validateEnv({ ...baseEnv, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(1);
    expect(validateEnv({ ...baseEnv, TRUST_PROXY: '2' }).TRUST_PROXY).toBe(2);
  });

  it.each(['true', 'proxy', '0', '-1', '1.5', ''])(
    'rejects unsafe or invalid TRUST_PROXY %p',
    (value) => {
      expect(() => validateEnv({ ...baseEnv, TRUST_PROXY: value })).toThrow(
        /TRUST_PROXY/,
      );
    },
  );

  it('normalizes CORS_ORIGIN entries to URL.origin (trailing slash, case, default port)', () => {
    const env = validateEnv({
      ...baseEnv,
      CORS_ORIGIN:
        'HTTP://LocalHost:5173/, https://Game.Example.com:443/path',
    });

    expect(env.CORS_ORIGIN).toBe(
      'http://localhost:5173,https://game.example.com',
    );
  });
});

/**
 * 生产配置 smoke 检查矩阵：覆盖部署前必须满足的全部项，确保
 * npm run check:production 的成功/失败路径与 env 校验一致。
 */
const productionBaseEnv: Record<string, string> = {
  ...baseEnv,
  NODE_ENV: 'production',
  CORS_ORIGIN: 'https://game.example.com/',
  DB_PASSWORD: 'strong-production-password',
  SESSION_SECRET: 'sQ7vP2mX9cR4tL8wN3yB6hK1zF5jD0aEfT2uW6pA9rN4cK8xL3',
  COOKIE_SECURE: 'true',
  COOKIE_SAMESITE: 'Lax',
  TRUST_PROXY: 'false',
  SEED_DEMO_ACCOUNT: 'false',
  DB_SSL: 'true',
  DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true',
};

describe('checkProductionConfig', () => {
  it('passes a complete production configuration and normalizes CORS_ORIGIN', () => {
    const result = checkProductionConfig(productionBaseEnv);

    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.env).toMatchObject({
      NODE_ENV: 'production',
      CORS_ORIGIN: 'https://game.example.com',
      COOKIE_SECURE: true,
      COOKIE_SAMESITE: 'Lax',
      TRUST_PROXY: false,
      SEED_DEMO_ACCOUNT: 'false',
      DB_SSL: true,
      DB_ALLOW_PUBLIC_KEY_RETRIEVAL: true,
    });
  });

  it('accepts TRUST_PROXY loopback/uniquelocal/positive hops and SEED_DEMO_ACCOUNT unset', () => {
    for (const trustProxy of ['loopback', 'uniquelocal', '1', '2']) {
      expect(
        checkProductionConfig({ ...productionBaseEnv, TRUST_PROXY: trustProxy })
          .ok,
      ).toBe(true);
    }
    const withoutSeedAccount = { ...productionBaseEnv };
    delete withoutSeedAccount.SEED_DEMO_ACCOUNT;
    const result = checkProductionConfig(withoutSeedAccount);
    expect(result.ok).toBe(true);
    expect(result.env?.SEED_DEMO_ACCOUNT).toBeUndefined();
  });

  it('accepts production without TLS when allowPublicKeyRetrieval is unset or false', () => {
    const withoutRetrieval: Record<string, string> = {
      ...productionBaseEnv,
      DB_SSL: 'false',
    };
    delete withoutRetrieval.DB_ALLOW_PUBLIC_KEY_RETRIEVAL;
    expect(checkProductionConfig(withoutRetrieval).ok).toBe(true);
    expect(
      checkProductionConfig({
        ...productionBaseEnv,
        DB_SSL: 'false',
        DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'false',
      }).ok,
    ).toBe(true);
    const emptyRetrieval = checkProductionConfig({
      ...productionBaseEnv,
      DB_SSL: 'false',
      DB_ALLOW_PUBLIC_KEY_RETRIEVAL: '',
    });
    expect(emptyRetrieval.ok).toBe(false);
    expect(emptyRetrieval.issues.join('\n')).toMatch(
      /DB_ALLOW_PUBLIC_KEY_RETRIEVAL/,
    );
  });

  it('rejects non-production NODE_ENV and missing values', () => {
    for (const nodeEnv of ['development', 'test', undefined, '']) {
      const result = checkProductionConfig({
        ...productionBaseEnv,
        NODE_ENV: nodeEnv,
      });
      expect(result.ok).toBe(false);
      expect(result.env).toBeNull();
      expect(result.issues.join('\n')).toMatch(/NODE_ENV/);
    }
  });

  it('rejects placeholder, short or low-entropy SESSION_SECRET', () => {
    const cases: Array<[string, RegExp]> = [
      ['replace-with-at-least-32-characters-random-secret', /禁止使用占位值/],
      ['x'.repeat(43), /字符熵过低/],
      ['x'.repeat(32), /长度至少 43 位/],
      ['abcd'.repeat(16), /字符熵过低/],
    ];
    for (const [secret, pattern] of cases) {
      const result = checkProductionConfig({
        ...productionBaseEnv,
        SESSION_SECRET: secret,
      });
      expect(result.ok).toBe(false);
      expect(result.env).toBeNull();
      expect(result.issues.join('\n')).toMatch(pattern);
    }
    expect(shannonEntropyBitsPerChar('')).toBe(0);
    expect(
      shannonEntropyBitsPerChar(productionBaseEnv.SESSION_SECRET ?? ''),
    ).toBeGreaterThanOrEqual(3.5);
  });

  it('rejects COOKIE_SECURE=false, invalid COOKIE_SAMESITE and SameSite=None without Secure', () => {
    const insecure = checkProductionConfig({
      ...productionBaseEnv,
      COOKIE_SECURE: 'false',
    });
    expect(insecure.ok).toBe(false);
    expect(insecure.issues.join('\n')).toMatch(/COOKIE_SECURE: 生产环境必须为 true/);

    const invalidSameSite = checkProductionConfig({
      ...productionBaseEnv,
      COOKIE_SAMESITE: 'lax',
    });
    expect(invalidSameSite.ok).toBe(false);
    expect(invalidSameSite.issues.join('\n')).toMatch(/COOKIE_SAMESITE/);

    const noneWithoutSecure = checkProductionConfig({
      ...productionBaseEnv,
      COOKIE_SAMESITE: 'None',
      COOKIE_SECURE: 'false',
    });
    expect(noneWithoutSecure.ok).toBe(false);
    expect(noneWithoutSecure.issues.join('\n')).toMatch(/SameSite=None/);
  });

  it('rejects raw TRUST_PROXY=true, wildcard or non-URL CORS_ORIGIN', () => {
    const rawTrue = checkProductionConfig({
      ...productionBaseEnv,
      TRUST_PROXY: 'true',
    });
    expect(rawTrue.ok).toBe(false);
    expect(rawTrue.issues.join('\n')).toMatch(/TRUST_PROXY/);

    const wildcard = checkProductionConfig({
      ...productionBaseEnv,
      CORS_ORIGIN: 'https://*.example.com',
    });
    expect(wildcard.ok).toBe(false);
    expect(wildcard.issues.join('\n')).toMatch(/CORS_ORIGIN/);
  });

  it('rejects SEED_DEMO_ACCOUNT=true, empty DB_PASSWORD and invalid DB TLS combination', () => {
    const seedEnabled = checkProductionConfig({
      ...productionBaseEnv,
      SEED_DEMO_ACCOUNT: 'true',
    });
    expect(seedEnabled.ok).toBe(false);
    expect(seedEnabled.issues.join('\n')).toMatch(/SEED_DEMO_ACCOUNT: 生产环境/);

    const noPassword = checkProductionConfig({
      ...productionBaseEnv,
      DB_PASSWORD: '',
    });
    expect(noPassword.ok).toBe(false);
    expect(noPassword.issues.join('\n')).toMatch(/DB_PASSWORD: 生产环境不能为空/);

    const invalidTls = checkProductionConfig({
      ...productionBaseEnv,
      DB_SSL: 'false',
      DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 'true',
    });
    expect(invalidTls.ok).toBe(false);
    expect(invalidTls.issues.join('\n')).toMatch(
      /DB_ALLOW_PUBLIC_KEY_RETRIEVAL: 生产环境未启用 TLS/,
    );
  });

  it('rejects DB_SYNCHRONIZE=true and invalid booleans in production', () => {
    const synchronize = checkProductionConfig({
      ...productionBaseEnv,
      DB_SYNCHRONIZE: 'true',
    });
    expect(synchronize.ok).toBe(false);
    expect(synchronize.issues.join('\n')).toMatch(/DB_SYNCHRONIZE/);

    const badSsl = checkProductionConfig({
      ...productionBaseEnv,
      DB_SSL: 'yes',
    });
    expect(badSsl.ok).toBe(false);
    expect(badSsl.issues.join('\n')).toMatch(/DB_SSL/);
  });
});
