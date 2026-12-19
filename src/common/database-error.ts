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
