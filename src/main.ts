import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';
import { loadEnv } from './config/load-env';

function printStartupError(error: unknown): void {
  console.error(`[startup] ${error instanceof Error ? error.message : String(error)}`);
}

async function bootstrap(): Promise<void> {
  try {
    const env = loadEnv();
    const app = await NestFactory.create(AppModule.forRoot(env));
    const configuredEnv = configureApp(app);
    await app.listen(configuredEnv.PORT);
    Logger.log(`API ready at http://localhost:${configuredEnv.PORT}/api`, 'Bootstrap');
  } catch (error) {
    printStartupError(error);
    process.exit(1);
  }
}

void bootstrap();
