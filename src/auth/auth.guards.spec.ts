import type { ExecutionContext } from '@nestjs/common';
import type { Response } from 'express';
import { DomainException } from '../common/domain.exception';
import { validateEnv, type Env } from '../config/env';
import { type AuthService } from './auth.service';
import {
  clearAuthCookies,
  parseCookies,
  setAuthCookies,
} from './cookie-utils';
import { CsrfGuard } from './csrf.guard';
import { RequireAuthGuard } from './require-auth.guard';
import { SessionTokenService } from './session-token.service';
import type { AuthenticatedRequest } from './types';

const env: Env = validateEnv({
  NODE_ENV: 'test',
  PORT: '3000',
  CORS_ORIGIN: 'http://localhost:5173',
  DB_HOST: '127.0.0.1',
  DB_PORT: '3308',
  DB_USERNAME: 'vn_app',
  DB_PASSWORD: '',
  DB_DATABASE: 'vn_game',
  DB_TEST_DATABASE: 'vn_game_test',
  DB_SYNCHRONIZE: 'false',
  SESSION_SECRET: 'a'.repeat(32),
  COOKIE_SECURE: 'false',
  COOKIE_SAMESITE: 'Lax',
  SESSION_TTL_SECONDS: '600',
});

function httpContext(request: Partial<AuthenticatedRequest>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('cookie-utils', () => {
  it('parses cookie headers', () => {
    expect(parseCookies('vn_session=abc.def; vn_csrf=token%201')).toEqual({
      vn_session: 'abc.def',
      vn_csrf: 'token 1',
    });
    expect(parseCookies(undefined)).toEqual({});
  });

  it('sets HttpOnly session cookie and readable CSRF cookie, then clears both', () => {
    const cookie = jest.fn();
    const clearCookie = jest.fn();
    const response = { cookie, clearCookie } as unknown as Response;

    setAuthCookies(response, {
      env,
      sessionToken: 'signed-token',
      csrfToken: 'csrf-token',
    });

    expect(cookie.mock.calls[0] as unknown[]).toEqual([
      'vn_session',
      'signed-token',
      expect.objectContaining({
        httpOnly: true,
        secure: false,
        sameSite: 'lax',
        path: '/',
        maxAge: 600_000,
      }),
    ]);
    expect(cookie.mock.calls[1] as unknown[]).toEqual([
      'vn_csrf',
      'csrf-token',
      expect.objectContaining({ httpOnly: false, sameSite: 'lax', path: '/' }),
    ]);

    clearAuthCookies(response, env);
    expect(clearCookie).toHaveBeenCalledWith(
      'vn_session',
      expect.objectContaining({ path: '/', httpOnly: true }),
    );
    expect(clearCookie).toHaveBeenCalledWith(
      'vn_csrf',
      expect.objectContaining({ path: '/', httpOnly: false }),
    );
  });
});

describe('CsrfGuard', () => {
  const tokenService = new SessionTokenService(env);

  function signedSession(csrf: string): string {
    return tokenService.sign('7', Date.now(), csrf);
  }

  it('accepts matching cookie, header and session-bound tokens', () => {
    const csrf = 'token-123';
    const request = {
      headers: {
        cookie: `vn_session=${signedSession(csrf)}; vn_csrf=${csrf}`,
        'x-csrf-token': csrf,
      },
    } as Partial<AuthenticatedRequest>;

    expect(new CsrfGuard(env, tokenService).canActivate(httpContext(request))).toBe(
      true,
    );
  });

  it('rejects a CSRF token that is not bound to the signed session (attacker-supplied cookie/header pair)', () => {
    const request = {
      headers: {
        cookie: `vn_session=${signedSession('session-bound')}; vn_csrf=attacker-token`,
        'x-csrf-token': 'attacker-token',
      },
    } as Partial<AuthenticatedRequest>;

    expectCsrfRejected(request);
  });

  it('rejects a legacy session token without an embedded csrf value', () => {
    const legacyToken = tokenService.sign('7');
    const request = {
      headers: {
        cookie: `vn_session=${legacyToken}; vn_csrf=token-123`,
        'x-csrf-token': 'token-123',
      },
    } as Partial<AuthenticatedRequest>;

    expectCsrfRejected(request);
  });

  it('rejects a request without a session cookie even when cookie and header match', () => {
    const request = {
      headers: {
        cookie: 'vn_csrf=token-123',
        'x-csrf-token': 'token-123',
      },
    } as Partial<AuthenticatedRequest>;

    expectCsrfRejected(request);
  });

  it.each([
    { cookie: undefined, header: 'token-123' },
    { cookie: 'vn_csrf=token-123', header: undefined },
    { cookie: 'vn_csrf=token-123', header: 'other-token' },
  ])('rejects missing or mismatched tokens with 403 CSRF_INVALID', (caseData) => {
    const request = {
      headers: {
        ...(caseData.cookie
          ? { cookie: `vn_session=${signedSession('token-123')}; ${caseData.cookie}` }
          : {}),
        ...(caseData.header ? { 'x-csrf-token': caseData.header } : {}),
      },
    } as Partial<AuthenticatedRequest>;

    expectCsrfRejected(request);
  });

  function expectCsrfRejected(request: Partial<AuthenticatedRequest>): void {
    try {
      new CsrfGuard(env, tokenService).canActivate(httpContext(request));
      throw new Error('expected CsrfGuard to reject');
    } catch (error) {
      expect(error).toBeInstanceOf(DomainException);
      expect((error as DomainException).code).toBe('CSRF_INVALID');
      expect((error as DomainException).getStatus()).toBe(403);
    }
  }
});

describe('RequireAuthGuard', () => {
  it('attaches the authenticated user for a valid session cookie', async () => {
    const authService = {
      getUserFromSessionToken: jest.fn().mockResolvedValue({
        id: '7',
        username: 'demo_player',
        displayName: null,
      }),
    };
    const guard = new RequireAuthGuard(authService as unknown as AuthService);
    const request = {
      headers: { cookie: 'vn_session=signed-token' },
    } as Partial<AuthenticatedRequest>;

    await expect(guard.canActivate(httpContext(request))).resolves.toBe(true);
    expect(authService.getUserFromSessionToken).toHaveBeenCalledWith('signed-token');
    expect((request as AuthenticatedRequest).user).toEqual({
      id: '7',
      username: 'demo_player',
      displayName: null,
    });
  });

  it('rejects missing or invalid session with 401 UNAUTHENTICATED', async () => {
    const authService = {
      getUserFromSessionToken: jest.fn().mockResolvedValue(null),
    };
    const guard = new RequireAuthGuard(authService as unknown as AuthService);

    await expect(
      guard.canActivate(httpContext({ headers: {} })),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
    await expect(
      guard.canActivate(
        httpContext({
          headers: { cookie: 'vn_session=invalid' },
        }),
      ),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
});
