/**
 * 前置条件判断的唯一实现：下发可见选项与提交选项校验共用。
 * 仅支持白名单 fragment_count + gte/lt/eq；未知结构一律视为不满足。
 */
export function evaluatePrerequisite(
  prerequisite: unknown,
  fragmentCount: number,
): boolean {
  if (prerequisite === null || prerequisite === undefined) {
    return true;
  }
  if (typeof prerequisite !== 'object') {
    return false;
  }
  const record = prerequisite as Record<string, unknown>;
  if (record.type !== 'fragment_count') {
    return false;
  }
  if (
    typeof record.value !== 'number' ||
    !Number.isInteger(record.value) ||
    record.value < 0
  ) {
    return false;
  }
  switch (record.op) {
    case 'gte':
      return fragmentCount >= record.value;
    case 'lt':
      return fragmentCount < record.value;
    case 'eq':
      return fragmentCount === record.value;
    default:
      return false;
  }
}
