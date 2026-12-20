import type { NextFunction, Request, Response } from 'express';
import type { Env } from '../config/env';

/**
 * API 响应安全头（纵深防御）：禁止 MIME 嗅探、禁止被嵌入 iframe、
 * 不泄露 Referer、限制浏览器权限特性；生产环境额外下发 HSTS。
 * CSP 以 default-src 'self' 为基线（JSON API 无内联脚本/OAuth 外链依赖）。
 */
export function securityHeadersMiddleware(
  env: Pick<Env, 'NODE_ENV' | 'COOKIE_SECURE'>,
): (_req: Request, res: Response, next: NextFunction) => void {
  const hstsEnabled = env.NODE_ENV === 'production' && env.COOKIE_SECURE;
  return (_req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=(), pointer-lock=(self)',
    );
    res.setHeader('Content-Security-Policy', "default-src 'self'");
    if (hstsEnabled) {
      res.setHeader(
        'Strict-Transport-Security',
        'max-age=31536000; includeSubDomains',
      );
    }
    next();
  };
}
