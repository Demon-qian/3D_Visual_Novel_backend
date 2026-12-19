import 'reflect-metadata';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';
import { loadEnv } from './config/load-env';
import { createOpenApiDocument, serializeOpenApiDocument } from './openapi/openapi';

async function main(): Promise<void> {
  const checkOnly = process.argv.includes('--check');
  const env = loadEnv();
  // preview 模式只扫描控制器元数据，不实例化 provider，OpenAPI 检查不依赖 MySQL 连接。
  const app = await NestFactory.create(AppModule.forRoot(env), {
    logger: false,
    preview: true,
  });
  configureApp(app);
  const document = createOpenApiDocument(app);
  await app.close();

  const outputPath = resolve(process.cwd(), process.env.OPENAPI_OUTPUT ?? 'openapi.json');
  const nextContent = serializeOpenApiDocument(document);

  if (checkOnly) {
    if (!existsSync(outputPath) || readFileSync(outputPath, 'utf8') !== nextContent) {
      throw new Error(
        `OpenAPI 文件与当前契约不一致：${outputPath}，请运行 npm run openapi:generate 并同步前端契约文件`,
      );
    }
    console.log(`OpenAPI check passed: ${outputPath}`);
    return;
  }

  writeFileSync(outputPath, nextContent, 'utf8');
  console.log(`OpenAPI generated: ${outputPath}`);
}

void main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
