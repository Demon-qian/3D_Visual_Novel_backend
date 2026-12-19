import { Module, type DynamicModule } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { HealthController } from './common/health/health.controller';
import { AppConfigModule, APP_ENV } from './config/app-config.module';
import type { Env } from './config/env';
import { buildDataSourceOptions } from './database/typeorm.config';

@Module({
  controllers: [HealthController],
  providers: [],
})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [
        AppConfigModule.forRoot(env),
        TypeOrmModule.forRootAsync({
          inject: [APP_ENV],
          useFactory: (runtimeEnv: Env) => buildDataSourceOptions(runtimeEnv),
        }),
      ],
    };
  }
}
