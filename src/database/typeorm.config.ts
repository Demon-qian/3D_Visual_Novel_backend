import { join } from 'node:path';
import type { DataSourceOptions } from 'typeorm';
import type { Env } from '../config/env';
import { ENTITIES } from './entities';

export function buildDataSourceOptions(
  env: Env,
  database: string = env.DB_DATABASE,
): DataSourceOptions {
  const allowPublicKeyRetrieval =
    env.DB_ALLOW_PUBLIC_KEY_RETRIEVAL ?? env.NODE_ENV !== 'production';
  return {
    type: 'mysql',
    host: env.DB_HOST,
    port: env.DB_PORT,
    username: env.DB_USERNAME,
    password: env.DB_PASSWORD,
    database,
    synchronize: false,
    migrationsRun: false,
    entities: [...ENTITIES],
    migrations: [join(__dirname, 'migrations', '*{.ts,.js}')],
    ...(env.DB_SSL ? { ssl: { rejectUnauthorized: true } } : {}),
    extra: {
      charset: 'utf8mb4',
      // 本地/CI 的隔离 MySQL 8 使用 caching_sha2_password 且未启用 TLS；
      // 仅 development/test 默认允许 mysql2 获取服务器 RSA 公钥，生产默认关闭。
      allowPublicKeyRetrieval,
    },
  };
}
