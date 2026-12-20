import type { NextFunction, Response } from 'express';
import type { Request } from 'express';

/**
 * API 响应安全头（纵深防御）：禁止 MIME 嗅探、禁止被嵌入 iframe、
 * 不泄露 Referer、限制浏览器权限特性。
 */
export function securityHeadersMiddleware(
  _req: Request,
  res: Response,
  next: NextFunction,
): void {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=(), pointer-lock=(self)',
  );
  next();
}
