import 'reflect-metadata';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { configureApp } from './configure-app';
import { loadEnv } from './config/load-env';

describe('engineering baseline (e2e)', () => {
  let app: INestApplication;
  let server: Server;

  beforeAll(async () => {
    const env = loadEnv();
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(env)],
    })
      // 基础测试不依赖本机 MySQL：替换运行时 DataSource，避免真正建立连接。
      .overrideProvider(DataSource)
      .useValue({ isInitialized: false, manager: {} })
      .compile();
    app = moduleRef.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    server = app.getHttpServer() as Server;
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/health returns service status and request id header', async () => {
    const response = await request(server).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.headers['x-request-id']).toMatch(/^[A-Za-z0-9_-]{8,128}$/);
    expect(response.body).toEqual({
      status: 'ok',
      service: '3d-visual-novel-backend',
    });
  });

  it('unknown route returns unified error body with code, message and requestId', async () => {
    const response = await request(server)
      .get('/api/does-not-exist')
      .set('x-request-id', 'e2e-request-1234');

    expect(response.status).toBe(404);
    expect(response.headers['x-request-id']).toBe('e2e-request-1234');
    expect(response.body).toEqual({
      code: 'NOT_FOUND',
      message: expect.any(String) as unknown,
      requestId: 'e2e-request-1234',
    });
  });
});
