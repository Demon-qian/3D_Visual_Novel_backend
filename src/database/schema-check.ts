import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { loadEnv } from '../config/load-env';
import { buildDataSourceOptions } from './typeorm.config';

async function main(): Promise<void> {
  const env = loadEnv();
  const useTestDatabase = process.argv.includes('--test');
  const dataSource = new DataSource(
    buildDataSourceOptions(
      env,
      useTestDatabase ? env.DB_TEST_DATABASE : env.DB_DATABASE,
    ),
  );
  await dataSource.initialize();

  try {
    const schemaLog = await dataSource.driver.createSchemaBuilder().log();
    const queries = [...schemaLog.upQueries, ...schemaLog.downQueries];

    if (queries.length > 0) {
      console.error(`数据库 schema 与实体不一致，共 ${queries.length} 条待执行变更：`);
      for (const query of queries) {
        console.error(query.query);
      }
      process.exitCode = 1;
      return;
    }

    const target = useTestDatabase ? env.DB_TEST_DATABASE : env.DB_DATABASE;
    console.log(`Schema check passed: database schema matches entities (${target}).`);
  } finally {
    await dataSource.destroy();
  }
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
