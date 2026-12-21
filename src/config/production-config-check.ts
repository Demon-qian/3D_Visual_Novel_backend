import { config as loadDotenv } from 'dotenv';
import { checkProductionConfig } from './env';

interface EnvSource {
  path: string;
  explicit: boolean;
}

function resolveEnvSource(argv: readonly string[]): EnvSource {
  const flagIndex = argv.indexOf('--env-file');
  if (flagIndex >= 0 && argv[flagIndex + 1]) {
    return { path: argv[flagIndex + 1] as string, explicit: true };
  }
  if (process.env.PRODUCTION_ENV_FILE) {
    return { path: process.env.PRODUCTION_ENV_FILE, explicit: true };
  }
  return { path: '.env', explicit: false };
}

/**
 * 部署前生产配置 smoke check：
 * 读取 .env（或 --env-file / PRODUCTION_ENV_FILE 指定的环境文件）并与当前进程环境变量合并，
 * 校验生产必填项。不连接数据库、不启动服务；失败时以非零退出并列出问题。
 * 显式指定环境文件时文件值优先于进程环境变量，避免 CI/部署 shell 中残留的
 * NODE_ENV/TRUST_PROXY 等值掩盖待检查的生产配置。
 */
function main(): void {
  const source = resolveEnvSource(process.argv.slice(2));
  const loaded = loadDotenv({
    path: source.path,
    quiet: true,
    override: source.explicit,
  });
  if (loaded.error) {
    console.error(`[check:production] 无法读取环境文件：${source.path}`);
    process.exitCode = 1;
    return;
  }
  const result = checkProductionConfig(process.env);
  if (!result.ok) {
    console.error(`[check:production] 生产配置检查失败（${result.issues.length} 项）：`);
    for (const issue of result.issues) {
      console.error(`- ${issue}`);
    }
    process.exitCode = 1;
    return;
  }
  const env = result.env;
  if (!env) {
    console.error('[check:production] 生产配置解析结果为空');
    process.exitCode = 1;
    return;
  }
  console.log(
    `[check:production] 生产配置检查通过：NODE_ENV=production, CORS_ORIGIN=${env.CORS_ORIGIN}, TRUST_PROXY=${String(env.TRUST_PROXY)}, COOKIE_SECURE=${String(env.COOKIE_SECURE)}, COOKIE_SAMESITE=${env.COOKIE_SAMESITE}, DB_SSL=${String(env.DB_SSL)}, DB_ALLOW_PUBLIC_KEY_RETRIEVAL=${String(env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL ?? 'unset')}, SEED_DEMO_ACCOUNT=${env.SEED_DEMO_ACCOUNT ?? 'unset'}`,
  );
}

main();
