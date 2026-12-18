# Backend Agent Notes

- 项目总规划见根目录 `3D 视觉小说项目规划简要说明.md`，以该文档为准。
- 目录职责：`src/location/` 地点与布局、`src/story/` 剧情节点与选项、`src/playthrough/` 进度/幂等推进/结局、`src/save/` 存档快照与 checkpoint、`src/auth/` 用户认证、`src/database/` migration/seed/剧情图校验、`content/story/` 剧情 JSON。
- 技术栈固定为 NestJS + TypeScript + MySQL + TypeORM + REST/OpenAPI；未经确认不得更改技术栈和数据库结构。
- `playthrough` 是进度唯一事实源，推进需事务、乐观锁与幂等；`save` 只读写 checkpoint。
- 剧情内容以 JSON + zod 维护并通过 seed 导入，不硬编码在业务代码。
- 不提交真实密钥；文档与阶段计划分别维护在 `docs/`、`plans/`。
