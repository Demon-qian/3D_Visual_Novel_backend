import type { NextFunction, Request, Response } from 'express';
import { DomainException } from './domain.exception';
import { HttpStatus } from '@nestjs/common';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function normalizeOriginList(corsOrigin: string): string[] {
  return corsOrigin
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  return Array.isArray(value) ? value[0] : value;
}

function forbidden(): DomainException {
  return new DomainException(
    HttpStatus.FORBIDDEN,
    'ORIGIN_FORBIDDEN',
    '请求来源不在允许列表中',
  );
}

/**
 * 写请求来源校验（纵深防御，配合 CSRF 双提交与会话绑定）：
 * 只要请求带有 Origin 或 Referer 头，其来源就必须在 CORS_ORIGIN 白名单内，
 * 否则返回 403 ORIGIN_FORBIDDEN；两者都不带的请求（同源旧浏览器、curl、supertest）
 * 交由 CSRF 层校验。Origin 为 "null"（沙箱 iframe/本地文件）视为不可信。
 */
export function createOriginCheckMiddleware(
  allowedOrigins: readonly string[],
): (req: Request, res: Response, next: NextFunction) => void {
  const allowed = new Set(allowedOrigins);
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }
    const origin = firstHeader(req.headers.origin);
    if (origin !== undefined) {
      if (!allowed.has(origin)) {
        throw forbidden();
      }
      next();
      return;
    }
    const referer = firstHeader(req.headers.referer);
    if (referer !== undefined) {
      let refererOrigin: string | null;
      try {
        refererOrigin = new URL(referer).origin;
      } catch {
        refererOrigin = null;
      }
      if (!refererOrigin || !allowed.has(refererOrigin)) {
        throw forbidden();
      }
    }
    next();
  };
}
