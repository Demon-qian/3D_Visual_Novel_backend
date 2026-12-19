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
npm run build         # 构建到 dist/
npm run start:prod    # 运行构建产物
npm run lint
npm run typecheck
npm run test
npm run verify        # lint + typecheck + test + build + openapi:check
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

`DB_SYNCHRONIZE` 固定为 `false`，建表只能走 TypeORM migration。当前初始 migration 为 `src/database/migrations/1797638400000-CreateCoreTables.ts`，表结构、兼容规则与认证 env 设计基线见 `docs/数据库设计.md`。

## 本轮未实现（命令入口会明确失败，不冒充通过）

- `npm run test:integration`：真实 MySQL 集成测试
- `npm run validate:story`：剧情图校验

实施计划与验收清单见 `plans/阶段一-工程底座与契约基线.md`。
