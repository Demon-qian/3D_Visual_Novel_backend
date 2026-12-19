import { HttpException } from '@nestjs/common';

/**
 * 业务可识别异常：响应体统一为 { code, message, requestId }，code 由业务显式给出。
 */
export class DomainException extends HttpException {
  constructor(
    status: number,
    readonly code: string,
    message: string,
  ) {
    super({ code, message }, status);
  }
}
