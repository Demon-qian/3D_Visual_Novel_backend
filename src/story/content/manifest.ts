import { z } from 'zod';

export const SUPPORTED_MANIFEST_SCHEMA_VERSIONS: readonly number[] = [1];
export const SUPPORTED_LAYOUT_SCHEMA_VERSIONS: readonly number[] = [1];

const SEMVER_PATTERN = /^(\d+)\.(\d+)\.(\d+)$/;

export interface Semver {
  major: number;
  minor: number;
  patch: number;
}

export function parseSemver(version: string): Semver | null {
  const match = SEMVER_PATTERN.exec(version);
  if (!match) {
    return null;
  }
  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);
  if (![major, minor, patch].every((part) => Number.isSafeInteger(part))) {
    return null;
  }
  return { major, minor, patch };
}

export function compareSemver(left: string, right: string): number {
  const a = parseSemver(left);
  const b = parseSemver(right);
  if (!a || !b) {
    throw new Error(`无效的语义化版本：${left} / ${right}`);
  }
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

export const semverSchema = z
  .string()
  .regex(SEMVER_PATTERN, '必须是 x.y.z 形式的语义化版本')
  .refine((value) => parseSemver(value) !== null, '版本号数值超出范围');

export const manifestSchema = z
  .strictObject({
    schemaVersion: z.number().int().min(1),
    contentVersion: semverSchema,
    compatibleFromVersion: semverSchema,
  })
  .superRefine((manifest, ctx) => {
    if (!SUPPORTED_MANIFEST_SCHEMA_VERSIONS.includes(manifest.schemaVersion)) {
      ctx.addIssue({
        code: 'custom',
        path: ['schemaVersion'],
        message: `不支持的 manifest schemaVersion：${manifest.schemaVersion}（当前支持：${SUPPORTED_MANIFEST_SCHEMA_VERSIONS.join(', ')}）`,
      });
    }
    if (
      parseSemver(manifest.compatibleFromVersion) !== null &&
      parseSemver(manifest.contentVersion) !== null &&
      compareSemver(manifest.compatibleFromVersion, manifest.contentVersion) > 0
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['compatibleFromVersion'],
        message: 'compatibleFromVersion 不能大于 contentVersion',
      });
    }
  });

export type StoryManifest = z.infer<typeof manifestSchema>;
