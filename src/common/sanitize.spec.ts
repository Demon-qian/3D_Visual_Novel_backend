import { sanitizeForLog } from './sanitize';

describe('sanitizeForLog', () => {
  it('redacts sensitive keys recursively while preserving safe values', () => {
    const input = {
      username: 'player',
      password: 'secret',
      nested: {
        token: 'abc',
        safe: 42,
        sessionId: 'sess',
      },
      headers: {
        authorization: 'Bearer abc',
        Cookie: 'sid=1',
        'x-request-id': 'req-12345678',
      },
    };

    expect(sanitizeForLog(input)).toEqual({
      username: 'player',
      password: '[REDACTED]',
      nested: {
        token: '[REDACTED]',
        safe: 42,
        sessionId: '[REDACTED]',
      },
      headers: {
        authorization: '[REDACTED]',
        Cookie: '[REDACTED]',
        'x-request-id': 'req-12345678',
      },
    });
  });

  it('redacts sensitive keys inside arrays', () => {
    expect(sanitizeForLog([{ secret: 'x' }, { safe: 'y' }])).toEqual([
      { secret: '[REDACTED]' },
      { safe: 'y' },
    ]);
  });

  it('stops recursion for overly deep objects', () => {
    let value: Record<string, unknown> = { leaf: 'ok' };
    for (let index = 0; index < 8; index += 1) {
      value = { next: value };
    }

    expect(JSON.stringify(sanitizeForLog(value))).toContain('[MaxDepth]');
  });

  it('returns primitive values unchanged', () => {
    expect(sanitizeForLog('text')).toBe('text');
    expect(sanitizeForLog(123)).toBe(123);
    expect(sanitizeForLog(null)).toBeNull();
  });
});
