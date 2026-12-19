import { join } from 'node:path';
import type { DataSourceOptions } from 'typeorm';
import type { Env } from '../config/env';
import { ENTITIES } from './entities';

export function buildDataSourceOptions(
  env: Env,
  database: string = env.DB_DATABASE,
): DataSourceOptions {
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
    extra: {
      charset: 'utf8mb4',
      // 本地/CI 的隔离 MySQL 8 使用 caching_sha2_password 且未启用 TLS；
      // 非 TLS 连接需要显式允许 mysql2 获取服务器 RSA 公钥。
      allowPublicKeyRetrieval: true,
    },
  };
}
