import { sanitizeForLog, sanitizeTextForLog } from './sanitize';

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

describe('sanitizeTextForLog', () => {
  it('redacts secrets from stack-like text and connection strings', () => {
    const raw = [
      'Error: connection failed',
      'password=super-secret token: abc123',
      'Authorization: Bearer top-secret-token',
      'Cookie: sid=session-secret',
      'mysql://root:mysql-secret@127.0.0.1:3308/vn_game',
    ].join('\n');

    const sanitized = sanitizeTextForLog(raw);

    expect(sanitized).not.toContain('super-secret');
    expect(sanitized).not.toContain('abc123');
    expect(sanitized).not.toContain('top-secret-token');
    expect(sanitized).not.toContain('session-secret');
    expect(sanitized).not.toContain('mysql-secret');
    expect(sanitized).toContain('[REDACTED]');
  });

  it('truncates overly long text', () => {
    expect(sanitizeTextForLog('x'.repeat(20), 10)).toHaveLength(10);
  });
});
