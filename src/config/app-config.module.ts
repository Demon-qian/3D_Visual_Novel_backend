import { Global, Module, type DynamicModule } from '@nestjs/common';
import type { Env } from './env';

export const APP_ENV = Symbol('APP_ENV');

@Global()
@Module({})
export class AppConfigModule {
  static forRoot(env: Env): DynamicModule {
    return {
      module: AppConfigModule,
      providers: [{ provide: APP_ENV, useValue: env }],
      exports: [APP_ENV],
    };
  }
}
