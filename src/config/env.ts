import { z } from 'zod';

export const SESSION_COOKIE_NAME = 'vn_session';
export const DEFAULT_CSRF_COOKIE_NAME = 'vn_csrf';
const SESSION_SECRET_MIN_LENGTH = 32;
const PLACEHOLDER_SECRET_PATTERN =
  /change[-_]?me|replace|placeholder|example|dev[-_]?only|development[-_]?only|test[-_]?only|insecure/i;

const portSchema = z
  .string()
  .trim()
  .regex(/^\d+$/, '必须是 1-65535 的整数')
  .transform((value) => Number(value))
  .pipe(z.number().int().min(1, '必须在 1-65535 之间').max(65535, '必须在 1-65535 之间'));

const passwordHashRoundsSchema = z
  .string()
  .trim()
  .regex(/^\d+$/, '必须是 10-14 的整数')
  .transform((value) => Number(value))
  .pipe(
    z
      .number()
      .int()
      .min(10, '必须在 10-14 之间')
      .max(14, '必须在 10-14 之间'),
  )
  .default(12);

const sessionTtlSecondsSchema = z
  .string()
  .trim()
  .regex(/^\d+$/, '必须是 300-2592000 的整数')
  .transform((value) => Number(value))
  .pipe(
    z
      .number()
      .int()
      .min(300, '必须在 300-2592000 之间')
      .max(2592000, '必须在 300-2592000 之间'),
  )
  .default(604800);

const sessionSecretSchema = z
  .string({ error: '不能为空' })
  .trim()
  .min(SESSION_SECRET_MIN_LENGTH, '长度至少 32 位');

const previousSecretsSchema = z
  .string()
  .transform((value) =>
    value
      .split(',')
      .map((secret) => secret.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.string().min(SESSION_SECRET_MIN_LENGTH, '每个旧密钥长度至少 32 位')))
  .default([]);

const cookieSecureSchema = z
  .enum(['true', 'false'], { error: '必须为 true 或 false' })
  .transform((value) => value === 'true')
  .default(true);

const cookieSameSiteSchema = z
  .enum(['Strict', 'Lax', 'None'], { error: '必须为 Strict、Lax 或 None' })
  .default('Lax');

const csrfCookieNameSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]+$/, '只能包含字母、数字、下划线和连字符')
  .refine(
    (value) => value !== SESSION_COOKIE_NAME,
    `不能与会话 Cookie 名 ${SESSION_COOKIE_NAME} 相同`,
  )
  .default(DEFAULT_CSRF_COOKIE_NAME);

/**
 * TRUST_PROXY 不接受裸 true：trust proxy=true 会信任任意来源的 X-Forwarded-For，
 * 登录限流键可被伪造绕过。只允许 false（默认）、受信代理拓扑关键字或明确的跳数。
 */
const trustProxySchema = z
  .string()
  .trim()
  .default('false')
  .superRefine((value, ctx) => {
    if (value === 'false' || value === 'loopback' || value === 'uniquelocal') {
      return;
    }
    if (/^[1-9]\d*$/.test(value)) {
      return;
    }
    ctx.addIssue({
      code: 'custom',
      message:
        '必须为 false、loopback、uniquelocal 或正整数跳数（不接受 true，避免伪造 X-Forwarded-For 绕过限流）',
    });
  })
  .transform((value): false | 'loopback' | 'uniquelocal' | number => {
    if (value === 'false') {
      return false;
    }
    if (value === 'loopback' || value === 'uniquelocal') {
      return value;
    }
    return Number(value);
  });

export const envSchema = z
  .object({
    // 必须显式设置：默认值会让生产部署漏配时按 development 运行，导致占位密钥、
    // 非 Secure Cookie、演示账号等生产加固全部失效。
    NODE_ENV: z.enum(['development', 'test', 'production'], {
      error: '必须显式设置为 development、test 或 production',
    }),
    PORT: portSchema,
    CORS_ORIGIN: z
      .string()
      .trim()
      .min(1, '不能为空')
      .transform((value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean)
          .map((origin) => {
            if (origin.includes('*') || !URL.canParse(origin)) {
              return origin;
            }
            return new URL(origin).origin;
          })
          .join(','),
      )
      .refine((value) => {
        const origins = value.split(',').filter(Boolean);
        return (
          origins.length > 0 &&
          origins.every((origin) => !origin.includes('*') && URL.canParse(origin))
        );
      }, '必须是合法的 URL 或逗号分隔的 URL 列表，且不能包含通配符'),
    DB_HOST: z.string().trim().min(1, '不能为空'),
    DB_PORT: portSchema,
    DB_USERNAME: z.string().trim().min(1, '不能为空'),
    DB_PASSWORD: z.string().default(''),
    DB_DATABASE: z.string().trim().min(1, '不能为空'),
    DB_TEST_DATABASE: z.string().trim().min(1, '不能为空'),
    DB_SYNCHRONIZE: z.literal('false', {
      error: '必须为 false，建表一律走 TypeORM migration',
    }),
    DB_SSL: z
      .enum(['true', 'false'], { error: '必须为 true 或 false' })
      .transform((value) => value === 'true')
      .default(false),
    DB_ALLOW_PUBLIC_KEY_RETRIEVAL: z
      .enum(['true', 'false'], { error: '必须为 true 或 false' })
      .transform((value) => value === 'true')
      .optional(),
    SESSION_SECRET: sessionSecretSchema,
    SESSION_SECRET_PREVIOUS: previousSecretsSchema,
    SESSION_TTL_SECONDS: sessionTtlSecondsSchema,
    COOKIE_SECURE: cookieSecureSchema,
    COOKIE_SAMESITE: cookieSameSiteSchema,
    CSRF_COOKIE_NAME: csrfCookieNameSchema,
    TRUST_PROXY: trustProxySchema,
    PASSWORD_HASH_ROUNDS: passwordHashRoundsSchema,
    SEED_DEMO_ACCOUNT: z.enum(['true', 'false']).optional(),
    SEED_DEMO_PASSWORD: z.string().trim().min(8, '至少 8 位').optional(),
    ALLOW_TEST_DB_TRUNCATE: z.enum(['true', 'false']).default('false'),
  })
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production' && env.DB_PASSWORD.trim() === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['DB_PASSWORD'],
        message: '生产环境不能为空',
      });
    }
    if (env.NODE_ENV === 'production' && env.SEED_DEMO_ACCOUNT === 'true') {
      ctx.addIssue({
        code: 'custom',
        path: ['SEED_DEMO_ACCOUNT'],
        message: '生产环境禁止启用演示账号 seed（必须为 false 或留空）',
      });
    }
    if (env.NODE_ENV === 'production' && !env.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: '生产环境必须为 true',
      });
    }
    if (env.COOKIE_SAMESITE === 'None' && !env.COOKIE_SECURE) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SAMESITE'],
        message: 'SameSite=None 时必须同时设置 COOKIE_SECURE=true',
      });
    }
    if (
      env.NODE_ENV === 'production' &&
      env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL === true &&
      !env.DB_SSL
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['DB_ALLOW_PUBLIC_KEY_RETRIEVAL'],
        message: '生产环境未启用 TLS（DB_SSL=true）时禁止开启 allowPublicKeyRetrieval',
      });
    }
    // 占位密钥在任何环境都拒绝：避免漏设 NODE_ENV 时公开示例值被用来伪造会话
    if (PLACEHOLDER_SECRET_PATTERN.test(env.SESSION_SECRET)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SESSION_SECRET'],
        message: '禁止使用占位值（请替换为至少 32 位的高熵随机字符串）',
      });
    }
    env.SESSION_SECRET_PREVIOUS.forEach((secret, index) => {
      if (PLACEHOLDER_SECRET_PATTERN.test(secret)) {
        ctx.addIssue({
          code: 'custom',
          path: ['SESSION_SECRET_PREVIOUS', index],
          message: '禁止使用占位值（请替换为至少 32 位的高熵随机字符串）',
        });
      }
    });
  });

export type Env = z.infer<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`环境变量校验失败:\n${issues.map((issue) => `- ${issue}`).join('\n')}`);
    this.name = 'EnvValidationError';
  }
}

export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (!result.success) {
    const issues = result.error.issues.map(
      (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`,
    );
    throw new EnvValidationError(issues);
  }
  return result.data;
}
