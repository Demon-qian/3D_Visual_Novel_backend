import { z } from 'zod';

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

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: portSchema,
    CORS_ORIGIN: z
      .string()
      .trim()
      .min(1, '不能为空')
      .refine((value) => {
        const origins = value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean);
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
