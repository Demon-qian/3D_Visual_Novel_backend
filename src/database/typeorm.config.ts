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
    },
  };
}
