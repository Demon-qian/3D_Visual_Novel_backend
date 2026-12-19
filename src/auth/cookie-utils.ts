import type { Response } from 'express';
import { SESSION_COOKIE_NAME, type Env } from '../config/env';

export function parseCookies(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) {
    return result;
  }
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator <= 0) {
      continue;
    }
    const name = part.slice(0, separator).trim();
    const rawValue = part.slice(separator + 1).trim();
    if (!name) {
      continue;
    }
    try {
      result[name] = decodeURIComponent(rawValue);
    } catch {
      result[name] = rawValue;
    }
  }
  return result;
}

type CookieSameSite = 'strict' | 'lax' | 'none';

function sameSiteOption(env: Env): CookieSameSite {
  return env.COOKIE_SAMESITE.toLowerCase() as CookieSameSite;
}

export interface AuthCookiesInput {
  env: Env;
  sessionToken: string;
  csrfToken: string;
}

export function setAuthCookies(res: Response, input: AuthCookiesInput): void {
  const common = {
    path: '/',
    secure: input.env.COOKIE_SECURE,
    sameSite: sameSiteOption(input.env),
    maxAge: input.env.SESSION_TTL_SECONDS * 1000,
  };
  res.cookie(SESSION_COOKIE_NAME, input.sessionToken, {
    ...common,
    httpOnly: true,
  });
  res.cookie(input.env.CSRF_COOKIE_NAME, input.csrfToken, {
    ...common,
    httpOnly: false,
  });
}

export function clearAuthCookies(res: Response, env: Env): void {
  const common = {
    path: '/',
    secure: env.COOKIE_SECURE,
    sameSite: sameSiteOption(env),
  };
  res.clearCookie(SESSION_COOKIE_NAME, { ...common, httpOnly: true });
  res.clearCookie(env.CSRF_COOKIE_NAME, { ...common, httpOnly: false });
}
