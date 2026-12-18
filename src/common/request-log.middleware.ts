import { Logger } from '@nestjs/common';
import type { NextFunction, Response } from 'express';
import type { RequestWithId } from './request-id.middleware';
import { sanitizeForLog } from './sanitize';

const httpLogger = new Logger('HTTP');

export function requestLogMiddleware(
  req: RequestWithId,
  res: Response,
  next: NextFunction,
): void {
  const startedAt = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const query: unknown = req.query;
    httpLogger.log(
      JSON.stringify({
        requestId: req.requestId ?? null,
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs: Number(durationMs.toFixed(1)),
        query: sanitizeForLog(query),
      }),
    );
  });
  next();
}
