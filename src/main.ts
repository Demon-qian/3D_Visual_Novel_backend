import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';
import type { Env } from './config/env';
import { loadEnv } from './config/load-env';

function printStartupError(error: unknown): void {
  console.error(`[startup] ${error instanceof Error ? error.message : String(error)}`);
}

async function bootstrap(): Promise<void> {
  let env: Env;
  try {
    env = loadEnv();
  } catch (error) {
    printStartupError(error);
    process.exit(1);
  }

  try {
    const app = await NestFactory.create(AppModule);
    configureApp(app, env);
    await app.listen(env.PORT);
    Logger.log(`API ready at http://localhost:${env.PORT}/api`, 'Bootstrap');
  } catch (error) {
    printStartupError(error);
    process.exit(1);
  }
}

void bootstrap();
