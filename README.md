# 3D 视觉小说 · Backend

后端技术栈：NestJS 11 + TypeScript 5.9 + MySQL + TypeORM + OpenAPI；不使用 Docker。

## 环境要求

- Node 22.23.4、npm 10.9.9（见 `.nvmrc` 与 `package.json`）
- 本地开发：`cp .env.example .env`，按需填写数据库配置；真实 `.env` 不提交
- 专用 MySQL 8.0.45 实例（端口 3308，库 `vn_game` / `vn_game_test`，数据目录 `/mnt/d/MySQL/vn-instance`）
  - 启停：`bash /mnt/d/MySQL/vn-instance/vn-mysql.sh start|stop|restart|status`
  - 健康检查、测试与构建不依赖 MySQL 启动；数据库迁移与集成测试需要先启动该实例

## 常用命令

```bash
npm ci
npm run start:dev     # 开发模式
npm run clean         # 删除 dist/ 与 *.tsbuildinfo
npm run build         # 先 clean 再构建到 dist/
npm run start:prod    # 运行构建产物
npm run lint
npm run typecheck
npm run test
npm run validate:story  # 校验 content/story 的 manifest、JSON schema 与剧情图（不依赖 MySQL）
npm run schema:check  # 校验实体与当前库 schema 一致（需先启动本机 MySQL）
npm run verify        # lint + typecheck + test + build + openapi:check（不依赖 MySQL）
npm run verify:local  # verify + schema:check（本地完整验证，CI 暂不接数据库）
```

## OpenAPI 契约

```bash
npm run openapi:generate   # 生成 openapi.json
npm run openapi:check      # 检查 openapi.json 是否与当前契约一致
```

前端契约快照需由后端发布的 OpenAPI 同步后重新生成类型，不手写重复 DTO。

## 数据库迁移（10 张业务表 migration 已创建）

```bash
npm run typeorm -- --help
npm run migration:run        # 开发库 vn_game
npm run migration:revert
npm run migration:generate -- src/database/migrations/<name>
npm run migration:run:test   # 测试库 vn_game_test
```

`DB_SYNCHRONIZE` 固定为 `false`，建表只能走 TypeORM migration。当前初始 migration 为 `src/database/migrations/1797638400000-CreateCoreTables.ts`，物理库包含 10 张业务表以及 TypeORM 基础设施表 `migrations`、`typeorm_metadata`；表结构、兼容规则与认证 env 设计基线见 `docs/数据库设计.md`。

迁移后运行 `npm run schema:check`，实体与数据库 schema 有漂移时会非零退出；该命令与 `verify:local` 需要本机 MySQL 已启动，不加入不依赖数据库的 `verify`/CI。

## 剧情内容与校验

内容包位于 `content/story/`：

- `manifest.json`：`schemaVersion`、`contentVersion`、`compatibleFromVersion`（兼容范围唯一来源）
- `locations.json`、`fragments.json`、`scene-layouts.json`、`story-nodes.json`、`story-choices.json`

当前为阶段一最小垂直切片内容（1 地点、1 布局、1 触发区、1 碎片、双结局），后续扩展为 3 地点约 30 节点。

```bash
npm run validate:story                   # 校验 content/story
npm run validate:story -- <内容目录>      # 校验指定目录
```

校验使用 zod schema 检查 manifest 与 JSON 结构，再执行剧情图校验（业务 ID、引用完整、触发区入口 1:1 且不作为选项目标、多入口可达 `story` 节点集合两两不相交、DAG、可达性、碎片可获得、双结局与最终选项互斥等）；失败时逐项列出问题并以非零退出。seed、`validate:story`、测试共用同一套 schema/校验器。

## 本轮未实现（命令入口会明确失败，不冒充通过）

- `npm run test:integration`：真实 MySQL 集成测试（仍为占位，待覆盖数据库级约束与 seed/兼容性用例后接入）

实施计划与验收清单见 `plans/阶段一-工程底座与契约基线.md`。
