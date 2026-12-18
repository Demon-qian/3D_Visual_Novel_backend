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
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'INTERNAL_SERVER_ERROR',
};

export function errorCodeForStatus(status: number): string {
  return ERROR_CODE_BY_STATUS[status] ?? `HTTP_${status}`;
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
    const message = isHttpException ? messageFromHttpException(exception) : '服务器内部错误';
    const requestId = request.requestId ?? 'unknown';

    if (!isHttpException) {
      const errorName = exception instanceof Error ? exception.name : 'UnknownError';
      this.logger.error(
        JSON.stringify({ requestId, status, code: errorCodeForStatus(status), errorName }),
      );
    }

    const body: ErrorResponseBody = {
      code: errorCodeForStatus(status),
      message,
      requestId,
    };
    response.status(status).json(body);
  }
}
