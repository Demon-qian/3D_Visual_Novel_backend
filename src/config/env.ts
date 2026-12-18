import { z } from 'zod';

const portSchema = z
  .string()
  .trim()
  .regex(/^\d+$/, '必须是 1-65535 的整数')
  .transform((value) => Number(value))
  .pipe(z.number().int().min(1, '必须在 1-65535 之间').max(65535, '必须在 1-65535 之间'));

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: portSchema,
  CORS_ORIGIN: z
    .string()
    .trim()
    .min(1, '不能为空')
    .refine(
      (value) =>
        value
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean)
          .every((origin) => URL.canParse(origin)),
      '必须是合法的 URL 或逗号分隔的 URL 列表',
    ),
  DB_HOST: z.string().trim().min(1, '不能为空'),
  DB_PORT: portSchema,
  DB_USERNAME: z.string().trim().min(1, '不能为空'),
  DB_PASSWORD: z.string().default(''),
  DB_DATABASE: z.string().trim().min(1, '不能为空'),
  DB_TEST_DATABASE: z.string().trim().min(1, '不能为空'),
  DB_SYNCHRONIZE: z.literal('false', {
    error: '必须为 false，建表一律走 TypeORM migration',
  }),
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
