import 'reflect-metadata';
import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from './app.module';
import { AuthRepository } from './auth/auth.repository';
import { configureApp } from './configure-app';
import { loadEnv } from './config/load-env';

function getSetCookies(
  header: string | string[] | undefined,
): string[] {
  if (!header) {
    return [];
  }
  return Array.isArray(header) ? header : [header];
}

function cookiePair(setCookies: string[], name: string): string {
  const found = setCookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!found) {
    throw new Error(`missing Set-Cookie for ${name}`);
  }
  const pair = found.split(';')[0] ?? '';
  return pair;
}

describe('engineering baseline (e2e)', () => {
  let app: INestApplication;
  let server: Server;
  let authRepository: {
    findByUsernameWithPassword: jest.Mock;
    findById: jest.Mock;
    updatePasswordHash: jest.Mock;
  };

  beforeAll(async () => {
    // 登录 e2e 只需要验证会话/CSRF 链路；把 bcrypt cost 降到 10 并让测试 hash
    // 与之匹配，避免 AuthService 因 cost 低于配置值而触发高 cost 重哈希。
    const env = { ...loadEnv(), PASSWORD_HASH_ROUNDS: 10 };
    const demoUser = {
      id: '1',
      username: 'demo_player',
      displayName: '演示玩家',
      passwordHash: bcrypt.hashSync('e2e-password', 10),
    };
    authRepository = {
      findByUsernameWithPassword: jest.fn().mockResolvedValue(demoUser),
      findById: jest
        .fn()
        .mockImplementation((id: string) =>
          Promise.resolve(id === demoUser.id ? demoUser : null),
        ),
      updatePasswordHash: jest.fn().mockResolvedValue(undefined),
    };
    const stubRepositories = new Map<unknown, object>();
    const stubDataSource = {
      isInitialized: false,
      manager: {},
      options: { type: 'mysql' },
      entityMetadatas: [],
      getRepository: (entity: unknown): object => {
        let repository = stubRepositories.get(entity);
        if (!repository) {
          repository = {};
          stubRepositories.set(entity, repository);
        }
        return repository;
      },
      destroy: jest.fn(),
      query: jest.fn(),
    };
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule.forRoot(env)],
    })
      // 基础测试不依赖本机 MySQL：替换运行时 DataSource，避免真正建立连接。
      .overrideProvider(DataSource)
      .useValue(stubDataSource)
      .overrideProvider(AuthRepository)
      .useValue(authRepository)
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

  it('sets baseline security headers on API responses (no HSTS outside production)', async () => {
    const response = await request(server).get('/api/health');

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('DENY');
    expect(response.headers['referrer-policy']).toBe('no-referrer');
    expect(response.headers['permissions-policy']).toContain('camera=()');
    expect(response.headers['content-security-policy']).toBe("default-src 'self'");
    expect(response.headers['strict-transport-security']).toBeUndefined();
  });

  it('rejects write requests from a foreign Origin or Referer with 403 ORIGIN_FORBIDDEN', async () => {
    const foreignOrigin = await request(server)
      .post('/api/auth/logout')
      .set('Origin', 'https://evil.example');
    expect(foreignOrigin.status).toBe(403);
    expect(foreignOrigin.body).toMatchObject({ code: 'ORIGIN_FORBIDDEN' });

    const foreignReferer = await request(server)
      .post('/api/auth/logout')
      .set('Referer', 'https://evil.example/page');
    expect(foreignReferer.status).toBe(403);
    expect(foreignReferer.body).toMatchObject({ code: 'ORIGIN_FORBIDDEN' });

    const allowedOrigin = await request(server)
      .post('/api/auth/logout')
      .set('Origin', 'http://localhost:5173');
    expect(allowedOrigin.status).toBe(403);
    expect(allowedOrigin.body).toMatchObject({ code: 'CSRF_INVALID' });
  });

  it('GET /api/health/ready returns 503 SERVICE_UNAVAILABLE when DataSource is not initialized', async () => {
    const response = await request(server).get('/api/health/ready');

    expect(response.status).toBe(503);
    expect(response.body).toEqual({
      code: 'SERVICE_UNAVAILABLE',
      message: expect.any(String) as unknown,
      requestId: expect.any(String) as unknown,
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

  it('GET /api/auth/session returns unauthenticated without cookies', async () => {
    const response = await request(server).get('/api/auth/session');

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.body).toEqual({
      authenticated: false,
      user: null,
      csrfCookieName: 'vn_csrf',
    });
  });

  it('protected playthrough endpoints return 401 UNAUTHENTICATED without session', async () => {
    const current = await request(server).get('/api/playthroughs/current');
    expect(current.status).toBe(401);
    expect(current.body).toMatchObject({ code: 'UNAUTHENTICATED' });

    const createNew = await request(server).post('/api/playthroughs/new');
    expect(createNew.status).toBe(401);
    expect(createNew.body).toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('protected progress endpoint returns 401 UNAUTHENTICATED without session', async () => {
    const progress = await request(server).get('/api/playthroughs/current/progress');
    expect(progress.status).toBe(401);
    expect(progress.body).toMatchObject({ code: 'UNAUTHENTICATED' });
  });

  it('login validates body and rejects wrong credentials', async () => {
    const invalid = await request(server)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({});
    expect(invalid.status).toBe(400);
    expect(invalid.body).toMatchObject({ code: 'VALIDATION_FAILED' });

    const wrong = await request(server)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'demo_player', password: 'wrong-password' });
    expect(wrong.status).toBe(401);
    expect(wrong.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });
  });

  it('rejects login from forged or missing Origin/Referer (login CSRF)', async () => {
    const forged = await request(server)
      .post('/api/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ username: 'demo_player', password: 'e2e-password' });
    expect(forged.status).toBe(403);
    expect(forged.body).toMatchObject({ code: 'ORIGIN_FORBIDDEN' });
    expect(forged.headers['cache-control']).toBe('no-store');
    expect(forged.headers.vary).toMatch(/Origin/);

    const missing = await request(server)
      .post('/api/auth/login')
      .send({ username: 'demo_player', password: 'e2e-password' });
    expect(missing.status).toBe(403);
    expect(missing.body).toMatchObject({ code: 'ORIGIN_FORBIDDEN' });

    const viaReferer = await request(server)
      .post('/api/auth/login')
      .set('Referer', 'http://localhost:5173/')
      .send({ username: 'demo_player', password: 'e2e-password' });
    expect(viaReferer.status).toBe(200);
  });

  it('login issues signed HttpOnly session cookie + CSRF cookie, session works, CSRF guard protects writes, logout clears cookies', async () => {
    const login = await request(server)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ username: 'demo_player', password: 'e2e-password' });

    expect(login.status).toBe(200);
    expect(login.headers['cache-control']).toBe('no-store');
    expect(login.body).toEqual({
      authenticated: true,
      user: { id: '1', username: 'demo_player', displayName: '演示玩家' },
      csrfCookieName: 'vn_csrf',
    });
    const setCookies = getSetCookies(login.headers['set-cookie']);
    const csrfCookieName = (login.body as { csrfCookieName: string }).csrfCookieName;
    const sessionCookieHeader = setCookies.find((cookie) =>
      cookie.startsWith('vn_session='),
    );
    const csrfCookieHeader = setCookies.find((cookie) =>
      cookie.startsWith(`${csrfCookieName}=`),
    );
    expect(sessionCookieHeader).toContain('HttpOnly');
    expect(csrfCookieHeader).not.toContain('HttpOnly');
    const sessionPair = cookiePair(setCookies, 'vn_session');
    const csrfPair = cookiePair(setCookies, csrfCookieName);
    const csrfToken = csrfPair.slice(`${csrfCookieName}=`.length);
    const cookieHeader = `${sessionPair}; ${csrfPair}`;

    const session = await request(server)
      .get('/api/auth/session')
      .set('Cookie', cookieHeader);
    expect(session.status).toBe(200);
    expect(session.body).toMatchObject({
      authenticated: true,
      user: { id: '1', username: 'demo_player' },
    });

    const missingCsrf = await request(server)
      .post('/api/playthroughs/new')
      .set('Cookie', cookieHeader);
    expect(missingCsrf.status).toBe(403);
    expect(missingCsrf.body).toMatchObject({ code: 'CSRF_INVALID' });

    const forgedPair = await request(server)
      .post('/api/playthroughs/new')
      .set('Cookie', `${sessionPair}; vn_csrf=attacker-token`)
      .set('X-CSRF-Token', 'attacker-token');
    expect(forgedPair.status).toBe(403);
    expect(forgedPair.body).toMatchObject({ code: 'CSRF_INVALID' });

    const logout = await request(server)
      .post('/api/auth/logout')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', csrfToken);
    expect(logout.status).toBe(204);
  });
});
