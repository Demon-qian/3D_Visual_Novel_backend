import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Logger,
  type ArgumentsHost,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  AllExceptionsFilter,
  errorCodeForStatus,
  resolveErrorCode,
} from './http-exception.filter';
import type { RequestWithId } from './request-id.middleware';

describe('errorCodeForStatus', () => {
  it.each([
    [400, 'BAD_REQUEST'],
    [401, 'UNAUTHENTICATED'],
    [403, 'FORBIDDEN'],
    [404, 'NOT_FOUND'],
    [409, 'CONFLICT'],
    [422, 'UNPROCESSABLE_ENTITY'],
    [500, 'INTERNAL_SERVER_ERROR'],
    [418, 'HTTP_418'],
  ] as const)('maps status %i to %s', (status, expectedCode) => {
    expect(errorCodeForStatus(status)).toBe(expectedCode);
  });
});

describe('resolveErrorCode', () => {
  it('returns a stable VALIDATION_FAILED code for ValidationPipe errors', () => {
    const exception = new BadRequestException({
      message: ['PORT 必须是整数', 'CORS_ORIGIN 不能为空'],
      error: 'Bad Request',
      statusCode: 400,
    });

    expect(resolveErrorCode(exception, 400)).toBe('VALIDATION_FAILED');
  });

  it('keeps BAD_REQUEST for non-validation bad requests', () => {
    expect(resolveErrorCode(new BadRequestException('bad input'), 400)).toBe('BAD_REQUEST');
  });
});

interface CapturedResponse {
  statusCode?: number;
  body?: unknown;
}

function runFilter(exception: unknown, requestId: string): CapturedResponse {
  const captured: CapturedResponse = {};
  const response = {
    status(statusCode: number) {
      captured.statusCode = statusCode;
      return {
        json(body: unknown) {
          captured.body = body;
        },
      };
    },
  } as unknown as Response;
  const request = { requestId } as unknown as RequestWithId;
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as ArgumentsHost;

  new AllExceptionsFilter().catch(exception, host);
  return captured;
}

describe('AllExceptionsFilter', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns unified body for HttpException', () => {
    const result = runFilter(new HttpException('资源不存在', HttpStatus.NOT_FOUND), 'req-12345678');

    expect(result.statusCode).toBe(HttpStatus.NOT_FOUND);
    expect(result.body).toEqual({
      code: 'NOT_FOUND',
      message: '资源不存在',
      requestId: 'req-12345678',
    });
  });

  it('returns stable validation code and readable joined message for validation errors', () => {
    const result = runFilter(
      new BadRequestException({
        message: ['fieldA 不能为空', 'fieldB 不合法'],
        error: 'Bad Request',
        statusCode: 400,
      }),
      'req-12345678',
    );

    expect(result.statusCode).toBe(HttpStatus.BAD_REQUEST);
    expect(result.body).toEqual({
      code: 'VALIDATION_FAILED',
      message: 'fieldA 不能为空; fieldB 不合法',
      requestId: 'req-12345678',
    });
  });

  it('returns unified 500 body for unexpected errors without leaking internals', () => {
    const result = runFilter(new Error('database credential leaked'), 'req-87654321');

    expect(result.statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(result.body).toEqual({
      code: 'INTERNAL_SERVER_ERROR',
      message: '服务器内部错误',
      requestId: 'req-87654321',
    });
  });

  it('does not expose HttpException messages for 5xx responses', () => {
    const result = runFilter(
      new HttpException('database credential leaked', HttpStatus.INTERNAL_SERVER_ERROR),
      'req-87654322',
    );

    expect(result.statusCode).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(result.body).toEqual({
      code: 'INTERNAL_SERVER_ERROR',
      message: '服务器内部错误',
      requestId: 'req-87654322',
    });
  });
});
