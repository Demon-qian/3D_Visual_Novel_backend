import { Module, type DynamicModule } from '@nestjs/common';
import { HealthController } from './common/health/health.controller';
import { AppConfigModule } from './config/app-config.module';
import type { Env } from './config/env';

@Module({
  controllers: [HealthController],
  providers: [],
})
export class AppModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppModule,
      imports: [AppConfigModule.forRoot(env)],
    };
  }
}
