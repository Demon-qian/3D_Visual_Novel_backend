import type { Response } from 'express';
import {
  REQUEST_ID_HEADER,
  requestIdMiddleware,
  resolveRequestId,
  type RequestWithId,
} from './request-id.middleware';

describe('resolveRequestId', () => {
  it('keeps a valid client supplied request id', () => {
    expect(resolveRequestId('client-request-1234')).toBe('client-request-1234');
  });

  it('generates a new uuid when the header is missing or invalid', () => {
    const generated = resolveRequestId(undefined);

    expect(generated).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('rejects invalid characters', () => {
    const generated = resolveRequestId('invalid id with spaces');

    expect(generated).not.toBe('invalid id with spaces');
    expect(generated).toHaveLength(36);
  });

  it('uses the first value when the header is repeated', () => {
    expect(resolveRequestId(['first-request-1234', 'second-request-1234'])).toBe(
      'first-request-1234',
    );
  });
});

describe('requestIdMiddleware', () => {
  it('attaches the request id to the request and response', () => {
    const request = {
      headers: { [REQUEST_ID_HEADER]: 'client-request-1234' },
    } as unknown as RequestWithId;
    const setHeader = jest.fn();
    const response = { setHeader } as unknown as Response;
    const next = jest.fn();

    requestIdMiddleware(request, response, next);

    expect(request.requestId).toBe('client-request-1234');
    expect(setHeader).toHaveBeenCalledWith('X-Request-Id', 'client-request-1234');
    expect(next).toHaveBeenCalledTimes(1);
  });
});
