import { z } from 'zod';
import { SchemaMigrationRegistry } from '../../common/schema-migration';

export const STORY_NODE_TYPE_VALUES = ['story', 'ending', 'completed'] as const;
export const ENDING_TYPE_VALUES = ['normal', 'true'] as const;
export const PREREQUISITE_OPERATORS = ['gte', 'lt', 'eq'] as const;

export type StoryNodeType = (typeof STORY_NODE_TYPE_VALUES)[number];
export type EndingType = (typeof ENDING_TYPE_VALUES)[number];
export type PrerequisiteOperator = (typeof PREREQUISITE_OPERATORS)[number];

const UNSIGNED_INT_MAX = 4_294_967_295;
const UNSIGNED_SMALLINT_MAX = 65_535;

export const BUSINESS_ID_PATTERN = /^[a-z0-9_]{1,64}$/;
export const businessIdSchema = z
  .string()
  .regex(BUSINESS_ID_PATTERN, '业务 ID 必须匹配 ^[a-z0-9_]+$ 且长度 1-64');

const geometryIdSchema = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,64}$/, '几何对象 ID 必须匹配 ^[A-Za-z0-9_-]{1,64}$');

const finiteNumberSchema = z
  .number()
  .refine((value) => Number.isFinite(value), '必须是有限数字');

export const locationSchema = z.strictObject({
  id: businessIdSchema,
  name: z.string().trim().min(1).max(100),
  description: z.string().max(500).nullable().default(null),
  sortOrder: z.number().int().min(0).max(UNSIGNED_INT_MAX),
});

export const fragmentSchema = z.strictObject({
  id: businessIdSchema,
  name: z.string().trim().min(1).max(100),
  description: z.string().max(500).nullable().default(null),
  sortOrder: z.number().int().min(0).max(UNSIGNED_INT_MAX),
});

export const prerequisiteSchema = z.strictObject({
  type: z.literal('fragment_count'),
  op: z.enum(PREREQUISITE_OPERATORS),
  value: z.number().int().min(0).max(UNSIGNED_INT_MAX),
});

export const storyNodeSchema = z
  .strictObject({
    id: businessIdSchema,
    locationId: businessIdSchema.nullable().default(null),
    nodeType: z.enum(STORY_NODE_TYPE_VALUES),
    endingType: z.enum(ENDING_TYPE_VALUES).nullable().default(null),
    speaker: z.string().trim().min(1).max(100).nullable().default(null),
    text: z.string().min(1),
    rewardFragmentId: businessIdSchema.nullable().default(null),
  })
  .superRefine((node, ctx) => {
    if (node.nodeType === 'ending') {
      if (node.endingType === null) {
        ctx.addIssue({
          code: 'custom',
          path: ['endingType'],
          message: 'ending 节点必须填写 endingType',
        });
      }
    } else if (node.endingType !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['endingType'],
        message: '非 ending 节点不能填写 endingType',
      });
    }

    if (node.nodeType === 'completed' && node.rewardFragmentId !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['rewardFragmentId'],
        message: 'completed 节点不能设置 rewardFragmentId',
      });
    }
  });

export const storyChoiceSchema = z.strictObject({
  id: businessIdSchema,
  nodeId: businessIdSchema,
  text: z.string().trim().min(1).max(500),
  nextNodeId: businessIdSchema.nullable().default(null),
  sortOrder: z.number().int().min(0).max(UNSIGNED_SMALLINT_MAX),
  prerequisite: prerequisiteSchema.nullable().default(null),
});

const spawnSchema = z.strictObject({
  x: finiteNumberSchema,
  y: finiteNumberSchema,
  z: finiteNumberSchema,
  yaw: finiteNumberSchema,
});

const boundsSchema = z
  .strictObject({
    minX: finiteNumberSchema,
    minY: finiteNumberSchema,
    minZ: finiteNumberSchema,
    maxX: finiteNumberSchema,
    maxY: finiteNumberSchema,
    maxZ: finiteNumberSchema,
  })
  .superRefine((bounds, ctx) => {
    if (bounds.minX >= bounds.maxX) {
      ctx.addIssue({
        code: 'custom',
        path: ['minX'],
        message: 'bounds 每个轴必须满足 min < max（X 轴非法）',
      });
    }
    if (bounds.minY >= bounds.maxY) {
      ctx.addIssue({
        code: 'custom',
        path: ['minY'],
        message: 'bounds 每个轴必须满足 min < max（Y 轴非法）',
      });
    }
    if (bounds.minZ >= bounds.maxZ) {
      ctx.addIssue({
        code: 'custom',
        path: ['minZ'],
        message: 'bounds 每个轴必须满足 min < max（Z 轴非法）',
      });
    }
  });

const geometryBoxTypeSchema = z.literal('box');

const buildingSchemaV1 = z.strictObject({
  id: geometryIdSchema,
  type: geometryBoxTypeSchema,
  bounds: boundsSchema,
});

const colliderSchemaV1 = z.strictObject({
  id: geometryIdSchema,
  type: geometryBoxTypeSchema,
  bounds: boundsSchema,
});

const geometrySchemaV1 = z.strictObject({
  buildings: z.array(buildingSchemaV1),
  colliders: z.array(colliderSchemaV1),
});

const triggerZoneSchema = z.strictObject({
  id: businessIdSchema,
  bounds: boundsSchema,
  prompt: z.string().trim().min(1).max(200),
  entryNodeId: businessIdSchema,
  completedNodeId: businessIdSchema,
});

const portalSchema = z.strictObject({
  id: businessIdSchema,
  bounds: boundsSchema,
  prompt: z.string().trim().min(1).max(200),
  targetLocationId: businessIdSchema,
});

export const layoutContentSchemaV1 = z.strictObject({
  spawn: spawnSchema,
  geometry: geometrySchemaV1,
  triggerZones: z.array(triggerZoneSchema).min(1, '布局至少需要 1 个触发区'),
  // 阶段六新增门户；旧布局行缺省为 []，保持向后兼容。
  portals: z.array(portalSchema).default([]),
});

export type LayoutContent = z.infer<typeof layoutContentSchemaV1>;

const layoutContentSchemas = new Map<number, z.ZodType<LayoutContent>>([
  [1, layoutContentSchemaV1],
]);

export const SUPPORTED_LAYOUT_SCHEMA_VERSIONS: readonly number[] = [
  ...layoutContentSchemas.keys(),
];

export function getLayoutContentSchema(
  schemaVersion: number,
): z.ZodType<LayoutContent> | undefined {
  return layoutContentSchemas.get(schemaVersion);
}

/** 当前布局 schema 版本（支持集内的最高版本）。 */
export const CURRENT_LAYOUT_SCHEMA_VERSION = Math.max(
  ...SUPPORTED_LAYOUT_SCHEMA_VERSIONS,
);

/**
 * 布局 schema 迁移注册表：旧 schemaVersion 的 layout_json 只有在注册了到当前
 * 版本的显式迁移函数时才允许读取；当前没有跨版本布局，默认空表即拒绝。
 */
export const LAYOUT_SCHEMA_MIGRATIONS = new SchemaMigrationRegistry<
  unknown,
  LayoutContent
>(CURRENT_LAYOUT_SCHEMA_VERSION);

export const sceneLayoutSchema = z
  .strictObject({
    id: businessIdSchema,
    locationId: businessIdSchema,
    layoutVersion: z.number().int().min(1).max(UNSIGNED_INT_MAX),
    schemaVersion: z.number().int().min(1).max(UNSIGNED_INT_MAX),
    compatibleFromVersion: z.number().int().min(1).max(UNSIGNED_INT_MAX),
    layout: z.unknown(),
  })
  .superRefine((layout, ctx) => {
    if (layout.compatibleFromVersion > layout.layoutVersion) {
      ctx.addIssue({
        code: 'custom',
        path: ['compatibleFromVersion'],
        message: 'compatibleFromVersion 不能大于 layoutVersion',
      });
    }
  });

export const storyContentSchema = z.strictObject({
  locations: z.array(locationSchema),
  fragments: z.array(fragmentSchema),
  sceneLayouts: z.array(sceneLayoutSchema),
  storyNodes: z.array(storyNodeSchema),
  storyChoices: z.array(storyChoiceSchema),
});

export type LocationContent = z.infer<typeof locationSchema>;
export type FragmentContent = z.infer<typeof fragmentSchema>;
export type PrerequisiteContent = z.infer<typeof prerequisiteSchema>;
export type StoryNodeContent = z.infer<typeof storyNodeSchema>;
export type StoryChoiceContent = z.infer<typeof storyChoiceSchema>;
export type RawSceneLayoutContent = z.infer<typeof sceneLayoutSchema>;
export type SceneLayoutContent = Omit<RawSceneLayoutContent, 'layout'> & {
  layout: LayoutContent;
};
export type RawStoryContent = z.infer<typeof storyContentSchema>;
export interface StoryContent {
  locations: LocationContent[];
  fragments: FragmentContent[];
  sceneLayouts: SceneLayoutContent[];
  storyNodes: StoryNodeContent[];
  storyChoices: StoryChoiceContent[];
}
