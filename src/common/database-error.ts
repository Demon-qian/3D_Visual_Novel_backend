export function isDuplicateEntryError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const record = error as {
    code?: unknown;
    errno?: unknown;
    driverError?: unknown;
  };
  if (record.code === 'ER_DUP_ENTRY' || record.errno === 1062) {
    return true;
  }
  return isDuplicateEntryError(record.driverError);
}

/**
 * 写事务遇到唯一键竞争或 InnoDB 锁冲突时允许有限次重试。
 */
export function isRetryableTransactionError(error: unknown): boolean {
  if (isDuplicateEntryError(error)) {
    return true;
  }
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const record = error as {
    code?: unknown;
    errno?: unknown;
    driverError?: unknown;
  };
  if (
    record.code === 'ER_LOCK_DEADLOCK' ||
    record.code === 'ER_LOCK_WAIT_TIMEOUT' ||
    record.errno === 1213 ||
    record.errno === 1205
  ) {
    return true;
  }
  return isRetryableTransactionError(record.driverError);
}
