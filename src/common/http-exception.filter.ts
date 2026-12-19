import {
  Catch,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { Response } from 'express';
import type { RequestWithId } from './request-id.middleware';
import { sanitizeTextForLog } from './sanitize';

export interface ErrorResponseBody {
  code: string;
  message: string;
  requestId: string;
}

const ERROR_CODE_BY_STATUS: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHENTICATED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'UNPROCESSABLE_ENTITY',
  [HttpStatus.TOO_MANY_REQUESTS]: 'TOO_MANY_REQUESTS',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'INTERNAL_SERVER_ERROR',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

export function errorCodeForStatus(status: number): string {
  return ERROR_CODE_BY_STATUS[status] ?? `HTTP_${status}`;
}

function isValidationException(exception: HttpException, status: number): boolean {
  if (status !== 400) {
    return false;
  }
  const response: string | object = exception.getResponse();
  return typeof response === 'object' && 'message' in response && Array.isArray(response.message);
}

const EXPLICIT_ERROR_CODE_PATTERN = /^[A-Z][A-Z0-9_]*$/;

export function resolveErrorCode(exception: unknown, status: number): string {
  if (exception instanceof HttpException) {
    const response: string | object = exception.getResponse();
    if (
      typeof response === 'object' &&
      'code' in response &&
      typeof response.code === 'string' &&
      EXPLICIT_ERROR_CODE_PATTERN.test(response.code)
    ) {
      return response.code;
    }
    if (isValidationException(exception, status)) {
      return 'VALIDATION_FAILED';
    }
  }
  return errorCodeForStatus(status);
}

function messageFromHttpException(exception: HttpException): string {
  const response: string | object = exception.getResponse();
  if (typeof response === 'string') {
    return response;
  }
  if ('message' in response) {
    const message: unknown = response.message;
    if (typeof message === 'string') {
      return message;
    }
    if (Array.isArray(message)) {
      return message.map((item) => String(item)).join('; ');
    }
  }
  return exception.message;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const response = http.getResponse<Response>();
    const request = http.getRequest<RequestWithId>();
    const isHttpException = exception instanceof HttpException;
    const status = isHttpException ? exception.getStatus() : HttpStatus.INTERNAL_SERVER_ERROR;
    const message =
      status >= 500
        ? '服务器内部错误'
        : isHttpException
          ? messageFromHttpException(exception)
          : '服务器内部错误';
    const requestId = request.requestId ?? 'unknown';
    const code = resolveErrorCode(exception, status);

    if (status >= 500) {
      const errorName = exception instanceof Error ? exception.name : 'UnknownError';
      const stack =
        exception instanceof Error && typeof exception.stack === 'string'
          ? sanitizeTextForLog(exception.stack)
          : null;
      this.logger.error(JSON.stringify({ requestId, status, code, errorName, stack }));
    }

    const body: ErrorResponseBody = { code, message, requestId };
    response.status(status).json(body);
  }
}
