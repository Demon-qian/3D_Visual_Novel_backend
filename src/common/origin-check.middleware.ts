import type { NextFunction, Request, Response } from 'express';
import { DomainException } from './domain.exception';
import { HttpStatus } from '@nestjs/common';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * 归一化白名单：统一转成 URL.origin（小写 host、去默认端口、去尾斜杠），
 * 与浏览器 Origin 头的格式保持一致；非法值原样保留（由 env 校验负责拒绝）。
 */
export function normalizeOrigin(origin: string): string {
  const trimmed = origin.trim();
  if (!trimmed || trimmed.includes('*') || !URL.canParse(trimmed)) {
    return trimmed;
  }
  return new URL(trimmed).origin;
}

export function normalizeOriginList(corsOrigin: string): string[] {
  return [...new Set(
    corsOrigin
      .split(',')
      .map((origin) => normalizeOrigin(origin))
      .filter(Boolean),
  )];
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

export interface OriginCheckOptions {
  /**
   * 要求请求必须携带可验证的 Origin/Referer（用于登录等未认证写接口防 login CSRF）：
   * 两者皆无时同样拒绝；不开启时两者皆无则交由 CSRF 层校验。
   */
  requireOrigin?: boolean;
}

/**
 * 写请求来源校验（纵深防御，配合 CSRF 双提交与会话绑定）：
 * 只要请求带有 Origin 或 Referer 头，其来源（经 URL.origin 归一化）就必须在
 * CORS_ORIGIN 白名单内，否则返回 403 ORIGIN_FORBIDDEN；Origin 为 "null"
 * （沙箱 iframe/本地文件）视为不可信。
 * 开启 requireOrigin 时（登录接口）不带 Origin/Referer 的写请求也会被拒绝。
 */
export function createOriginCheckMiddleware(
  allowedOrigins: readonly string[],
  options: OriginCheckOptions = {},
): (req: Request, res: Response, next: NextFunction) => void {
  const allowed = new Set(allowedOrigins.map((origin) => normalizeOrigin(origin)));
  const requireOrigin = options.requireOrigin === true;
  const reject = (res: Response): never => {
    // 403 早于 /api/auth 的 no-store 与 CORS Vary 设置，这里补上避免缓存串来源
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Vary', 'Origin');
    throw forbidden();
  };
  return (req: Request, res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method.toUpperCase())) {
      next();
      return;
    }
    const origin = firstHeader(req.headers.origin);
    if (origin !== undefined) {
      // Origin: null 与会话不匹配来源统一拒绝；允许列表中的 Origin 按归一化后比较
      const matches =
        origin !== 'null' &&
        allowed.has(normalizeOrigin(origin));
      if (!matches) {
        reject(res);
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
        reject(res);
      }
      next();
      return;
    }
    if (requireOrigin) {
      reject(res);
    }
    next();
  };
}
