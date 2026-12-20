import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../config/app-config.module';
import type { Env } from '../config/env';
import { constantTimeEqual } from './crypto';

export interface SessionTokenPayload {
  userId: string;
  expiresAt: number;
  /** 签发时随机生成的 CSRF 串，与 CSRF Cookie / 请求头绑定（缺失视为旧版会话）。 */
  csrf?: string;
}

interface RawTokenPayload {
  sub?: unknown;
  exp?: unknown;
  csrf?: unknown;
}

@Injectable()
export class SessionTokenService {
  constructor(@Inject(APP_ENV) private readonly env: Env) {}

  sign(
    userId: string,
    now: number = Date.now(),
    csrf?: string,
  ): string {
    const expiresAt = Math.floor(now / 1000) + this.env.SESSION_TTL_SECONDS;
    const payload: { sub: string; exp: number; csrf?: string } = {
      sub: userId,
      exp: expiresAt,
    };
    if (csrf) {
      payload.csrf = csrf;
    }
    const payloadPart = Buffer.from(
      JSON.stringify(payload),
      'utf8',
    ).toString('base64url');
    const signaturePart = this.signPayload(payloadPart, this.env.SESSION_SECRET);
    return `${payloadPart}.${signaturePart}`;
  }

  verify(
    token: string,
    now: number = Date.now(),
  ): SessionTokenPayload | null {
    const parts = token.split('.');
    if (parts.length !== 2) {
      return null;
    }
    const [payloadPart, signaturePart] = parts;
    if (!payloadPart || !signaturePart) {
      return null;
    }
    const secrets = [
      this.env.SESSION_SECRET,
      ...this.env.SESSION_SECRET_PREVIOUS,
    ];
    const signatureValid = secrets.some((secret) =>
      constantTimeEqual(
        this.signPayload(payloadPart, secret),
        signaturePart,
      ),
    );
    if (!signatureValid) {
      return null;
    }
    try {
      const parsed = JSON.parse(
        Buffer.from(payloadPart, 'base64url').toString('utf8'),
      ) as RawTokenPayload;
      if (
        typeof parsed.sub !== 'string' ||
        parsed.sub.length === 0 ||
        typeof parsed.exp !== 'number' ||
        !Number.isInteger(parsed.exp)
      ) {
        return null;
      }
      if (parsed.exp * 1000 <= now) {
        return null;
      }
      if (parsed.csrf !== undefined && typeof parsed.csrf !== 'string') {
        return null;
      }
      return {
        userId: parsed.sub,
        expiresAt: parsed.exp,
        ...(parsed.csrf ? { csrf: parsed.csrf } : {}),
      };
    } catch {
      return null;
    }
  }

  private signPayload(payloadPart: string, secret: string): string {
    return createHmac('sha256', secret)
      .update(payloadPart)
      .digest('base64url');
  }
}
