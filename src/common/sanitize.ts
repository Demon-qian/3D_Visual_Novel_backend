const SENSITIVE_KEY_PATTERN = /(password|passwd|secret|token|cookie|authorization|session)/i;
const MAX_DEPTH = 5;
const MAX_TEXT_LOG_LENGTH = 4000;
const AUTH_HEADER_PATTERN = /\b(authorization|cookie|set-cookie)\s*[:=]\s*[^\r\n]+/gi;
const URL_CREDENTIALS_PATTERN = /\b([a-z][a-z0-9+.-]*:\/\/[^:\s/@]+:)([^@\s/]+)(@)/gi;
const SENSITIVE_PAIR_PATTERN =
  /\b(password|passwd|pwd|secret|token|authorization|cookie|session)\b(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;&]+)/gi;

export function sanitizeForLog(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) {
    return '[MaxDepth]';
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForLog(item, depth + 1));
  }

  const result: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    result[key] = SENSITIVE_KEY_PATTERN.test(key) ? '[REDACTED]' : sanitizeForLog(item, depth + 1);
  }
  return result;
}

export function sanitizeTextForLog(
  value: string,
  maxLength: number = MAX_TEXT_LOG_LENGTH,
): string {
  return value
    .replace(AUTH_HEADER_PATTERN, '$1: [REDACTED]')
    .replace(URL_CREDENTIALS_PATTERN, '$1[REDACTED]$3')
    .replace(SENSITIVE_PAIR_PATTERN, '$1$2[REDACTED]')
    .slice(0, maxLength);
}
