# 3D 视觉小说 · Backend

后端技术栈：NestJS 11 + TypeScript 5.9 + MySQL + TypeORM + OpenAPI；不使用 Docker。

文档索引与阶段状态总表见 [`docs/README.md`](docs/README.md)（阶段一~六设计说明与 `plans/` 方案/验收记录逐一对应）。

## 环境要求

- Node 22.23.4、npm 10.9.9（见 `.nvmrc` 与 `package.json`）
- 本地开发：`cp .env.example .env`，按需填写数据库配置；真实 `.env` 不提交
- 专用 MySQL 8.0.45 实例（端口 3308，库 `vn_game` / `vn_game_test`，数据目录 `/mnt/d/MySQL/vn-instance`）
  - 启停：`bash /mnt/d/MySQL/vn-instance/vn-mysql.sh start|stop|restart|status`
  - 单元测试、`validate:story`、`build` 与 `verify` 不依赖 MySQL 启动；服务启动时会建立运行时 TypeORM 连接，数据库迁移、`schema:check`、seed 与集成测试需要先启动该实例
- 认证与 Cookie env（`docs/数据库设计.md` 3.11）：`SESSION_SECRET`（必填，≥ 32 位；任何环境都禁止占位值，含 replace/change-me/example/placeholder 等）、`NODE_ENV`（必填，无默认值，漏设直接启动失败）、`SESSION_SECRET_PREVIOUS`（逗号分隔旧密钥，每个 ≥ 32 位）、`SESSION_TTL_SECONDS`（300–2592000，默认 `604800`）、`COOKIE_SECURE`（默认 `true`，生产必须 `true`；本地 http 调试可显式设 `false`）、`COOKIE_SAMESITE`（`Strict`/`Lax`/`None`，默认 `Lax`；`None` 必须 `COOKIE_SECURE=true`）、`CSRF_COOKIE_NAME`（默认 `vn_csrf`，不得与会话 Cookie 名 `vn_session` 相同；实际值通过 login/session 响应 `csrfCookieName` 下发给前端）
- `TRUST_PROXY`：`false`（默认）/ `loopback` / `uniquelocal` / 正整数跳数；不接受裸 `true`（会信任任意 `X-Forwarded-For` 绕过登录限流）。部署在反向代理后时必须按实际跳数配置（如 `TRUST_PROXY=1`），否则所有用户共享代理 IP，登录限流退化为全局共享
- 数据库连接 env：`DB_SSL`（默认 `false`；建议生产启用 TLS）与 `DB_ALLOW_PUBLIC_KEY_RETRIEVAL`（development/test 默认 `true`，production 默认 `false`；生产未启用 `DB_SSL` 时禁止显式开启）
- `PASSWORD_HASH_ROUNDS`：bcrypt cost，整数 10–14，默认 `12`（见 `.env.example`）
- `SEED_DEMO_ACCOUNT` / `SEED_DEMO_PASSWORD`：演示账号 seed 开关与密码；默认只在 development/test 启用，密码只从 env 读取（`.env.example` 仅提供开发默认示例 `VnDemo@2026`）
- `ALLOW_TEST_DB_TRUNCATE`：集成测试清表护栏开关，默认 `false`；仅当测试库名不以 `_test` 结尾时才允许显式设为 `true`

> 注：`docs/测试与可执行信任体系升级方案.md` 中的“架构 ESLint 边界 / 测试库初始化脚本 / 证据映射”等条目属于后续工程治理建议，当前未落地；发布口径以 `plans/发布验收清单.md` 与 `plans/阶段一-工程底座与契约基线.md` 的实际验收记录为准。

### 生产部署必填 env 与部署前检查

部署前必须至少满足下表；`npm run check:production` 会在启动前一次性核对并列出全部问题（脚本不连接数据库、不启动服务）：

| 配置项 | 生产要求 | 不满足时 |
|---|---|---|
| `NODE_ENV` | 必须显式 `production`（无默认值） | 启动失败 `NODE_ENV` 校验不通过 |
| `SESSION_SECRET` | 高熵随机值，长度 ≥ 43、字符熵 ≥ 3.5 bits/char，不含占位词（推荐 `node -e "crypto.randomBytes(32).toString('hex')"`） | 启动失败 / `check:production` 拒绝 |
| `SESSION_SECRET_PREVIOUS` | 留空或逗号分隔的旧密钥，每个同样满足长度/熵/非占位 | 同上 |
| `COOKIE_SECURE` | 必须 `true` | 启动失败 |
| `COOKIE_SAMESITE` | `Strict` / `Lax` / `None`；选 `None` 时 `COOKIE_SECURE` 必须为 `true` | 启动失败 |
| `CORS_ORIGIN` | 逗号分隔的合法来源，禁止通配符；加载时按 `URL.origin` 归一化（尾斜杠/大小写/默认端口不影响匹配） | 启动失败；写请求与登录被 `403 ORIGIN_FORBIDDEN` |
| `TRUST_PROXY` | 仅 `false` / `loopback` / `uniquelocal` / 正整数跳数；**绝不接受裸 `true`**；反向代理后按实际跳数配置（如 `TRUST_PROXY=1`） | 启动失败；`false` 时经代理的请求共享代理 IP，登录限流退化为全局共享 |
| `SEED_DEMO_ACCOUNT` | `false` 或留空（production 禁止 `true`） | 启动失败 |
| `SEED_DEMO_PASSWORD` | 生产 `SEED_DEMO_ACCOUNT` 关闭时可留空 | 启用演示账号时缺少密码会报错 |
| `DB_PASSWORD` | 生产必须非空 | 启动失败 |
| `DB_SSL` + `DB_ALLOW_PUBLIC_KEY_RETRIEVAL` | 生产未启用 `DB_SSL=true` 时禁止显式开启 `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true`；不设置该开关时按环境默认（production 默认关闭） | 启动失败 |
| `DB_SYNCHRONIZE` | 必须 `false`（建表只走 migration） | 启动失败 |

```bash
# 部署前检查（默认读取 .env，可用 --env-file 指定环境文件；失败非零退出并列出问题）
npm run check:production
npm run check:production -- --env-file /path/to/production.env
# 成功后按需执行迁移/构建后启动
npm run migration:run && npm run build && npm run start:prod
```

**登录接口的 Origin/Referer 要求**：`POST /api/auth/login` 强制要求 `Origin`（或 `Referer`）命中 `CORS_ORIGIN` 白名单，两者都没有同样返回 `403 ORIGIN_FORBIDDEN`（防 login CSRF）。因此用 `curl` 调试登录必须显式带白名单内的 `Origin` 头，例如：

```bash
curl -i -X POST http://localhost:3000/api/auth/login \
  -H 'Origin: http://localhost:5173' -H 'Content-Type: application/json' \
  -d '{"username":"demo_player","password":"VnDemo@2026"}'
```

写请求（`/api/playthroughs/*`、`/api/triggers/*`、`POST /api/auth/logout`）除需带 `X-CSRF-Token`（值等于登录下发的 CSRF Cookie 与会话内嵌 token）外，若带 `Origin`/`Referer` 也必须命中白名单；非浏览器客户端的只读接口不受此限制。`npm audit` 结果在 CI `audit` job 中作为可见门槛；`production-config` job 用随机密钥写临时 production env 校验 `check:production`，并反向校验 `TRUST_PROXY=true` 与 `NODE_ENV=development` 必须失败。

**跨站部署（前端与后端不同源）**：此时 Cookie 为跨站 Cookie，且浏览器的 `Origin` 是前端真实来源，不能沿用本地 `http://localhost:5173` 的配置。必须同时满足：

- `COOKIE_SAMESITE=None` 且 `COOKIE_SECURE=true`（`None` 缺少 `Secure` 会在加载时被拒绝；还需全程 HTTPS）
- `CORS_ORIGIN` 填前端真实暴露的 Origin（如 `https://novel.example.com`，不带路径；多个源用逗号分隔；禁止通配符），登录/写请求的 `Origin`/`Referer` 必须命中该白名单
- 后端位于反向代理/负载均衡后时 `TRUST_PROXY` 按实际代理跳数配置（如 `TRUST_PROXY=1`，绝不使用裸 `true`），`false` 会使所有经代理请求共享代理 IP、登录限流退化为全局共享
- `NODE_ENV=production`、`SEED_DEMO_ACCOUNT=false`、`DB_SYNCHRONIZE=false`、高熵 `SESSION_SECRET` 等其余生产项同下表

跨站生产 env 完整示例：

```ini
NODE_ENV=production
PORT=3000
CORS_ORIGIN=https://novel.example.com
COOKIE_SECURE=true
COOKIE_SAMESITE=None
TRUST_PROXY=1
SEED_DEMO_ACCOUNT=false
DB_HOST=db.internal
DB_PORT=3306
DB_USERNAME=vn_app
DB_PASSWORD=<强随机密码>
DB_DATABASE=vn_game
DB_TEST_DATABASE=vn_game_test
DB_SYNCHRONIZE=false
DB_SSL=true
SESSION_SECRET=<node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))" 生成>
```

```bash
npm run check:production -- --env-file /path/to/production.cross-site.env
# 使用 curl 调试跨站部署时 Origin 必须是前端真实来源
curl -i -X POST https://api.novel.example.com/api/auth/login \
  -H 'Origin: https://novel.example.com' -H 'Content-Type: application/json' \
  -d '{"username":"<user>","password":"<password>"}'
```

注：前端 `VITE_API_BASE_URL` 需指向后端同源或跨站地址并按生产构建；本仓库默认开发模式通过 Vite 代理走同源 `http://localhost:5173`，跨站部署不在本地联调路径内，上线前请按上面组合核对。

## 常用命令

```bash
npm ci
npm run start:dev        # 开发模式
npm run clean            # 删除 dist/ 与 *.tsbuildinfo
npm run build            # 先 clean 再构建，并断言 dist/main.js 存在
npm run start:prod       # 运行构建产物
npm run lint
npm run typecheck
npm run test             # 单元测试，不依赖 MySQL
npm run validate:story   # 校验 content/story 的 manifest、JSON schema 与剧情图（不依赖 MySQL）
npm run check:production # 生产配置 smoke 检查（默认 .env；--env-file 指定文件；不连库不启动服务）
npm run verify           # lint + typecheck + test + validate:story + build + openapi:check（不依赖 MySQL）
npm run migration:run        # 开发库 vn_game
npm run migration:run:test   # 测试库 vn_game_test
npm run seed             # 开发库：内容 seed + 演示账号 seed（需 MySQL）
npm run seed:test        # 测试库：内容 seed + 演示账号 seed（需 MySQL）
npm run schema:check     # 校验实体与当前开发库 schema 一致（需 MySQL）
npm run schema:check -- --test # 校验实体与测试库 schema 一致
npm run test:integration # 真实 MySQL 集成测试（使用 vn_game_test，需 MySQL）
npm run verify:local     # verify + schema:check（本地完整验证，CI 暂不接数据库）
```

## OpenAPI 契约

```bash
npm run openapi:generate   # 生成 openapi.json
npm run openapi:check      # 检查 openapi.json 是否与当前契约一致
```

前端契约快照需由后端发布的 OpenAPI 同步后重新生成类型，不手写重复 DTO。

## 数据库迁移（10 张业务表 migration 已创建并冻结）

```bash
npm run typeorm -- --help
npm run migration:run        # 开发库 vn_game
npm run migration:revert
npm run migration:generate -- src/database/migrations/<name>
npm run migration:run:test   # 测试库 vn_game_test
npm run migration:show
```

`DB_SYNCHRONIZE` 固定为 `false`，建表只能走 TypeORM migration。当前初始 migration 为 `src/database/migrations/1797638400000-CreateCoreTables.ts`，物理库包含 10 张业务表以及 TypeORM 基础设施表 `migrations`、`typeorm_metadata`；表结构、兼容规则与认证 env 设计基线见 `docs/数据库设计.md`。

**初始 migration 已冻结**：`1797638400000-CreateCoreTables.ts` 仅在项目尚无业务数据阶段允许调整；从现在起禁止原地修改任何已执行过的 migration 文件，任何表结构变化只能新增 migration 并在本地/测试库执行验证。

迁移后运行 `npm run schema:check`（或校验测试库 `npm run schema:check -- --test`），实体与数据库 schema 有漂移时会非零退出；该命令与 `verify:local` 需要本机 MySQL 已启动，不加入不依赖数据库的 `verify`/CI `verify` job，但已加入 CI `integration` job。

MySQL 连接说明：本地/CI 的隔离 MySQL 8 默认使用 `caching_sha2_password` 且未启用 TLS；development/test 下 `buildDataSourceOptions` 默认 `extra.allowPublicKeyRetrieval = true` 以允许 mysql2 获取服务器 RSA 公钥。生产环境默认关闭该开关，启用 TLS 时设置 `DB_SSL=true`；env 校验禁止 production + 未启用 `DB_SSL` 时显式开启 `DB_ALLOW_PUBLIC_KEY_RETRIEVAL=true`。

## 运行时 TypeORM 接入

- `AppModule` 通过 `TypeOrmModule.forRootAsync` 注入 `APP_ENV` 并复用 `buildDataSourceOptions`（`entities=ENTITIES`、`synchronize=false`、`migrationsRun=false`），服务启动时建立 MySQL 连接；领域模块按 `auth`、`location`、`story`、`playthrough`、`save` 引入。
- `npm run verify`（含单测、e2e、`validate:story`、构建、`openapi:check`）不依赖 MySQL：e2e 用 stub 替换 `DataSource`，OpenAPI 生成使用 Nest `preview` 模式不实例化 provider；`verify:local`、migration、seed 与集成测试仍需本机 MySQL。

## 认证与垂直切片接口（阶段一）

- `GET /api/health` 为 liveness；`GET /api/health/ready` 检查 `DataSource.isInitialized` 并执行 `SELECT 1`，失败返回 503 `SERVICE_UNAVAILABLE`。
- 认证：`POST /api/auth/login`（bcrypt 校验、不存在用户也执行固定 dummy bcrypt、进程内限流预占/失败退避、cost 低于配置时重哈希）、`GET /api/auth/session`、`POST /api/auth/logout`（需 CSRF）。会话使用 HttpOnly + Secure + SameSite 的 HMAC 签名无状态 Cookie（`SESSION_SECRET_PREVIOUS` 支持轮换验签），同时签发非 HttpOnly 的 CSRF Cookie，写请求通过 `X-CSRF-Token` 双提交校验；`/api/auth/**` 响应带 `Cache-Control: no-store`，5xx 对外统一“服务器内部错误”。
- 归属与 guard：`RequireAuthGuard`、`CurrentUser`、`CsrfGuard`、`PlaythroughOwnershipGuard`；Guard 从 DTO `playthroughId` / 路径参数校验归属，Service 再二次校验；ended 存档返回 422 `INVALID_STATE`，无任何 playthrough 才返回 404；进度接口按会话用户校验归属（403 `PLAYTHROUGH_FORBIDDEN`）。
- 地点列表：`GET /api/locations`（需登录）按 `sortOrder` 升序返回全部地点，供大厅/漫游层做地点切换。
- 只读布局（阶段六新增）：`GET /api/locations/:locationId/layout`（需登录，`BusinessIdPipe` 校验）返回当前布局 DTO（含 `portals`）；未开局预览校园使用，不创建 playthrough、不写 checkpoint、不改变进度；错误 400 `VALIDATION_FAILED` / 401 / 404 `LOCATION_NOT_FOUND` / 500 `DATA_INTEGRITY_ERROR`。
- 进度与图鉴：`GET /api/playthroughs/current/progress`（需登录）返回全量碎片收集状态、各地点当前布局触发区完成状态与到访状态（无存档返回空骨架），用于大厅图鉴展示。
- 安全加固（2026-12-20）：CSRF token 内嵌进签名会话 token（写请求必须 `Cookie == X-CSRF-Token == 会话内嵌值`，旧会话因无内嵌值需重新登录）；带 `Origin`/`Referer` 的写请求必须命中 `CORS_ORIGIN` 白名单（归一化后比较），否则 403 `ORIGIN_FORBIDDEN` 并带 `Cache-Control: no-store` 与 `Vary: Origin`；`/api/auth/login` 额外强制要求 Origin/Referer 命中白名单（两者都没有也拒绝，防 login CSRF；非浏览器客户端登录请显式带 `Origin` 或 `Referer`）；API 响应附加 `X-Content-Type-Options: nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy: no-referrer`、`Permissions-Policy`、`Content-Security-Policy: default-src 'self'`，生产环境（`NODE_ENV=production` 且 `COOKIE_SECURE=true`）下发 HSTS；`SchemaMigrationRegistry` 显式迁移注册表（`needsMigration` 独立判断）接入快照 schemaVersion / 幂等响应 response_schema_version / 布局 schemaVersion：注册了迁移才允许读旧版本并按当前结构校验，未注册或迁移失败（抛错/返回空/畸形结果）一律明确拒绝（409 `SAVE_SCHEMA_UNSUPPORTED` / `IDEMPOTENCY_RESPONSE_UNSUPPORTED` / `LAYOUT_SCHEMA_UNSUPPORTED`），不静默迁移、不重置、不泄漏原始 500。
- 图鉴失败语义（严格拒绝，不降级、不伪造数据）：图鉴复用 `GET /current` 的归属与 checkpoint 校验，旧存档 schema/content/layout 不兼容时返回 409（`SAVE_SCHEMA_UNSUPPORTED` / `SAVE_CONTENT_INCOMPATIBLE` / `LAYOUT_INCOMPATIBLE` / `LAYOUT_SCHEMA_UNSUPPORTED`）或 500 `DATA_INTEGRITY_ERROR`，前端大厅展示可读错误、错误码与 requestId 并提供重试，不静默迁移或重置。
- 垂直切片：`POST /api/playthroughs/new`、`GET /api/playthroughs/current`（优先 active；无 active 时返回最近 ended 用于结局刷新恢复；事实源与 checkpoint 在同一 REPEATABLE READ 只读事务读取）、`POST /api/playthroughs/enter-location`、`POST /api/triggers/:triggerId/interact`、`POST /api/playthroughs/current/choices`。三个写 DTO 均显式携带 `playthroughId`，Service 按该 ID 行锁推进，`request_hash` 也纳入 `playthroughId`。写操作单事务内完成乐观锁（`expectedVersion`）、事务内 `SELECT ... FOR UPDATE`、选项推进、碎片发放、版本 +1 与自动存档；三个写事务在修改前统一校验 checkpoint 兼容性/一致性/布局兼容；只有提交选项写 `playthrough_choice_log`（`idempotencyKey`、`request_hash`、`response_schema_version`、`result_json`），同 user + 同 playthroughId + 同键 + 同 body 才重放；playthroughId 不同或 body 不同返回 409 `IDEMPOTENCY_CONFLICT`，唯一键/死锁有限重试。
- 领域边界：`auth` 会话与归属；`location` 只读地点/布局并做布局兼容判断；`story` 只读内容并暴露可见节点/选项（前置条件单点实现）；`playthrough` 为进度唯一事实源，负责事务/乐观锁/幂等/碎片/快照编排；`save` 只读写 checkpoint 与快照构造/一致性校验。

## 剧情内容与校验

内容包位于 `content/story/`：

- `manifest.json`：`schemaVersion`、`contentVersion`、`compatibleFromVersion`（兼容范围唯一来源）
- `locations.json`、`fragments.json`、`scene-layouts.json`、`story-nodes.json`、`story-choices.json`

阶段六（2026-12-23，内容 v2.3.0）新增 `loc_campus`（`sortOrder=0`，新游戏首地点）与 `layout_campus_v1`（4 个程序化 box 建筑：图书馆楼/旧教学楼/天台翼楼/公告栏），校园放 1 个信息触发区 `zone_campus_notice`（→ `node_campus_notice_01` → `choice_campus_notice_01_ok` 回漫游 → `node_campus_notice_done`，不发碎片）；布局顶层新增 `portals`（6 个：校园 3 入口 + 3 室内出口，默认 `[]` 兼容旧布局行）。为携带 `portals`，室内布局提升版本并换新 ID：`layout_library_v4`（v4）、`layout_loc_old_building_v3`（v3）、`layout_loc_rooftop_v3`（v3），旧布局行保留；`contentVersion=2.3.0`、`compatibleFromVersion=1.0.0`。当前内容：4 地点（校园/图书馆/旧教学楼/天台）、4 布局、6 门户、6 触发区、5 碎片、32 节点、30 选项、双结局（真结局需 ≥4 碎片）。v1.0.0 发布口径仍冻结为 3 地点/5 触发区/30 节点/29 选项/252 单测/40 集成测试/129 前端测试，阶段六数字另行记录。

```bash
npm run validate:story                   # 校验 content/story
npm run validate:story -- <内容目录>      # 校验指定目录
```

校验使用 zod schema 检查 manifest、JSON 结构与按 `schemaVersion` 分派的布局 geometry（v1 的 building/collider 严格校验 `id`、`type: "box"`、`bounds`，未知/缺少字段拒绝），再执行剧情图校验：同一类型业务 ID 各自唯一（不同类型命名空间隔离）、触发区 ID 跨布局全局唯一、引用完整、触发区入口 1:1 且不作为选项目标、多入口可达 `story` 节点集合两两不相交、DAG、可达性、碎片可获得、全局可达状态传播（允许先游玩其他触发区获得碎片再进入依赖它的触发区；状态带最大数量上限并在超限时给出可诊断错误）判定最终节点选项互斥与双结局条件可达等；失败时逐项列出问题并以非零退出。seed、`validate:story`、测试共用同一套 schema/校验器。

## 内容与演示账号 seed

seed 复用 `validateStoryDirectory`（manifest + zod schema + 剧情图校验），校验失败直接取消，不写数据库。

```bash
npm run seed        # 写 vn_game
npm run seed:test   # 写 vn_game_test
npm run seed -- --test
```

- 在单个 MySQL 事务内执行：先做内容兼容守卫，再导入内容与演示账号；任何失败整体回滚。
- 内容兼容守卫：读取旧 `save_snapshot`（`location_id`/`layout_version`/`current_node_id`/`ending_node_id` 及 `content_version`）与 `playthrough_choice_log`（`node_id`/`next_node_id`）引用；引用内容不在当前内容包且历史行 `content_version` 超出 `manifest.compatibleFromVersion ~ contentVersion` 兼容范围（或不存在）时拒绝 seed，避免旧存档继续游戏拿到不完整内容。
- 布局版本漂移守卫：库中已存在同业务 ID 且同 `layout_version` 的布局行，而当前内容包的 `schema_version`/`compatible_from_version`/`layout_json` 内容发生变化（规范化 JSON 比较，键序无关）时拒绝 seed，要求提升 `layoutVersion` 并使用新的布局 ID；防止旧存档/旧日志记录的 `layout_version` 被错误地当作新布局继续使用。
- 布局可达性校验（`validate:story`）：出生点不能落在建筑/碰撞体内，且每个触发区必须能从出生点按玩家尺寸（半径 0.35、高 1.7）网格 BFS 走到；无法到达时给出诊断并失败。
- 历史唯一键守卫：不在当前内容包中的历史地点/碎片占用 `sort_order`，或历史选项占用 `(node_id, sort_order)`，与当前内容包冲突时拒绝 seed（三张内容表均有对应唯一键），避免 INSERT 以数据库唯一键错误失败。
- 按稳定业务 ID 幂等写入 5 张内容表（`save()`：按主键 SELECT 后 INSERT 或仅更新非主键列；不使用 `INSERT ... ON DUPLICATE KEY UPDATE`，避免二级唯一键冲突时对历史行执行带主键赋值的 UPDATE）；只在当前内容包中的行写入 `content_version = manifest.contentVersion`，保留的历史行不覆盖 `content_version`、不删除。
- 演示账号：用户名 `demo_player`，密码只从 `SEED_DEMO_PASSWORD` 读取（`.env.example` 提供开发默认示例 `VnDemo@2026`，仅课程演示，不是任何个人真实账号或复用密码）；数据库只保存 bcryptjs 生成的 `$2b$` 哈希（`PASSWORD_HASH_ROUNDS`，默认 12），不存明文；已存在时不重复创建、不覆盖已有密码哈希。
- 安全边界：默认只在 development/test 启用演示账号 seed（`SEED_DEMO_ACCOUNT` 未设置或为 `true`）；production 下 `SEED_DEMO_ACCOUNT=true` 会在环境变量校验阶段报错要求关闭，`SEED_DEMO_ACCOUNT=false`/留空时 seed 跳过演示账号（输出 `demoUser=skipped`）；显式传 `seedDemoAccount: true` 也会被拒绝。
- 历史行与内容版本规则以 `docs/数据库设计.md` 第 6 节为准。

## 真实 MySQL 集成测试

```bash
npm run test:integration
```

- 使用 `vn_game_test`，运行前需启动本机 MySQL；测试会自动执行 migration、清空并回滚业务表数据。
- 测试库护栏（连接前校验，防止误删开发库）：`NODE_ENV=production` 直接拒绝；`DB_TEST_DATABASE` 不得等于 `DB_DATABASE`；库名必须以 `_test` 结尾，否则必须显式设置 `ALLOW_TEST_DB_TRUNCATE=true`；`resetBusinessTables` 会再次校验数据源库名与 `DB_TEST_DATABASE` 一致后才 TRUNCATE。
- 覆盖 9.2 数据库级约束拒绝（重复幂等键、重复节点消耗、重复碎片、双 active、重复快照版本、复合外键、CHECK 等）、seed 幂等/历史行保留/事务回滚/校验失败不写库/兼容守卫（含布局内容变化未提升 `layoutVersion`、历史行占用唯一键时拒绝）/production 跳过或拒绝演示账号，以及垂直切片真实链路（登录—进入地点—触发—提交选项—自动存档—幂等重放—刷新恢复、双结局（普通结局与最终选项前置条件拒绝、跨地点收集碎片达成真结局）、结局后同键重试、跨 playthrough 复用键、并发仅推进一次、读写交错一致性、跨用户归属 403、过期版本 409、非法选项/错误节点/对话中触发其他区域或切地点 422、已完成触发区只读返回固定完成节点、checkpoint 不兼容/不一致拒绝、旧 `schemaVersion=0` 快照读写拒绝且不改状态、事务回滚）。
- CI：`.github/workflows/ci.yml` 的 `verify` / `integration` job 均先 `cp .env.example .env` 并用 `node -e crypto.randomBytes` 生成随机 `SESSION_SECRET` 覆盖 `.env` 中的占位值（占位密钥在任何环境都会被环境校验拒绝），再执行 `npm run verify` 与 `npm run migration:run:test` → `npm run schema:check -- --test` → `npm run test:integration`；`verify` job 仍不依赖 MySQL，`npm run verify` 不包含 `test:integration`/`schema:check`（`schema:check` 保留在本地 `verify:local` 并加入 CI integration job）。另有独立 `audit` job 执行 `npm audit --omit=dev --audit-level=moderate`（生产依赖 0 漏洞；devDependencies 传递的 moderate 告警需 @nestjs/cli 12 breaking 升级，记录为后续项）；另有独立 `production-config` job 以随机密钥生成临时 production env 运行 `npm run check:production`，并反向校验 `TRUST_PROXY=true` 与 `NODE_ENV=development` 必须被拒绝（显式 `--env-file` 时文件值优先于进程环境变量，避免 shell 残留值掩盖配置错误）。

## 已完成状态与后续阶段

- 后端阶段一范围已落地并收紧正确性：工程底座与 CI、数据库与 migration/seed、剧情校验、运行时 TypeORM、认证与归属、最小垂直切片接口与业务级真实 MySQL 集成测试；显式 `playthroughId` 幂等语义已固定；seed 新增布局版本漂移守卫与历史唯一键守卫，写入改为按主键 `save()`。
- 内容状态：`content/story` 已扩展至 v2.3.0（4 地点、4 布局、6 门户、6 触发区、5 碎片、32 节点、30 选项、双结局；校园 `loc_campus` 为 `sortOrder=0` 首地点，`layout_campus_v1` 含 4 个程序化建筑与信息触发区，室内布局升级为 `layout_library_v4` / `layout_loc_old_building_v3` / `layout_loc_rooftop_v3` 并带 `portals`，旧布局行保留）；`validate:story` 额外校验出生点无遮挡、触发区可达与门户重叠/Y 轴合法性；`compatibleFromVersion=1.0.0`，v1 存档可在后续内容下无损继续。v2.2.0 为阶段五 v1.0.0 发布口径（3 地点、5 触发区、30 节点、29 选项），阶段六扩展见本节末尾与上文“剧情内容与校验”。
- 跨端状态：前端已接入登录/大厅/Three.js 漫游（程序化场景、Pointer Lock、包围盒碰撞、触发区判定）/对话/结局 UI 与地点切换，三地点几何已可在真实浏览器中走位、绕行与触发，实机跑通“登录—新游戏—跨 3 地点收集 5 碎片—真结局—刷新恢复”；大厅已展示碎片图鉴与各地点探索进度（`GET /api/playthroughs/current/progress`）。
- 阶段四收尾（2026-12-21）：旧存档迁移方案确认为“当前无旧 schema 需要迁移，三个迁移注册表默认空表，未注册即 409 严格拒绝、不静默迁移/重置”，不新增演示迁移或破坏性升级；单测断言三处默认空表，集成测试补旧 `schemaVersion=0` 快照读写拒绝且状态不变。将来需要破坏性 schema 升级时，在对应 `SchemaMigrationRegistry.register()` 注册显式迁移并同步版本/兼容声明与测试。
- 阶段五联调狗粮（2026-12-21，已完成）：真实 MySQL 集成测试补普通结局与前置条件拒绝、跨用户归属、版本冲突、非法选项/节点/状态、已完成触发区只读、旧 schema 拒绝等覆盖（3 suites / 40 tests）；真实浏览器走查（内置浏览器 + CDP 模拟 Pointer Lock）跑通登录恢复—新游戏—三地点走位绕行与触发—侧分支回主链—普通结局—刷新恢复—跨三地点 5 碎片真结局（version 32）—大厅图鉴与事实源一致—图鉴 409 失败态与重试，控制台无 error/warn；后端 `npm run verify` 22 suites / 252 tests（含生产配置 smoke 检查单测 9 条）、`openapi:check` 一致；`npm audit --omit=dev --audit-level=moderate` 0 漏洞。
- 最终收尾（2026-12-21）：新增 `npm run check:production` 生产配置 smoke 检查（`src/config/env.ts` 的 `checkProductionConfig` + `src/config/production-config-check.ts` CLI，覆盖 NODE_ENV/SESSION_SECRET 高熵/Secure/SameSite/CORS 归一化/TRUST_PROXY/SEED_DEMO_ACCOUNT/DB_SSL 组合）；README 增加“生产部署必填 env”表格与 login Origin/curl 说明；`docs/数据库设计.md` 3.10 写明 `save_snapshot` 首期不裁剪与后续裁剪约束；CI 增加 `audit` job；新增 `plans/发布验收清单.md` 统一发布口径。
- 已知剩余项：`CORS_ORIGIN` 未包含的源（如 `http://127.0.0.1:5173`）访问写接口会被 `ORIGIN_FORBIDDEN` 拒绝，本地联调请使用 `http://localhost:5173` 或显式加入白名单（白名单条目会按 `URL.origin` 归一化，尾斜杠/大小写/默认端口不影响匹配）；3D 美术级建模与图鉴展示优化未开始；`save_snapshot` 裁剪、架构级 ESLint 边界与信任体系升级属于后续扩展（见 `plans/发布验收清单.md` 第 5 节）。
- 真实桌面浏览器人工确认：2026-12-21 使用者已在桌面 Chrome/Edge 完成一次完整闭环并确认“目前没问题”（Pointer Lock/WASD/鼠标转向、ESC 清键、三地点走位碰撞、E 触发暂停、真结局、刷新恢复、大厅图鉴与事实源一致、图鉴失败态重试、StrictMode 无 WebGL 累积）；记录见 `frontend/plans/阶段三-剧情闭环.md` 第 11 节。
- 发布收尾（2026-12-21）：CI 新增 `production-config` job（合格 production env 通过 + `TRUST_PROXY=true`/`NODE_ENV=development` 反向校验必须失败；显式 `--env-file` 时文件值优先于进程环境变量）；README 补充跨站部署（`COOKIE_SAMESITE=None` + `COOKIE_SECURE=true` + 前端真实 Origin + `TRUST_PROXY` 跳数）完整 env 示例；发布验收清单 HEAD 口径更新为后端基线 `4ac7bf3` / 前端基线 `7fd3e4f`；发布 tag：后端仓库 `backend/v1.0.0`（基线 `4ac7bf3` + 本次收尾提交）、前端仓库 `frontend/v1.0.0`（基线 `7fd3e4f` + 本次收尾提交）。

实施计划与验收清单见 `plans/阶段一-工程底座与契约基线.md` 与 `plans/发布验收清单.md`。

阶段六（3D 校园门户与内容扩展）已定决策见 `docs/阶段六-校园与美术升级已定决策.md`，实施方案见 `plans/阶段六-校园门户与内容扩展方案.md`。第 1 步后端基础设施已落地（2026-12-23）：内容 v2.3.0（4 地点/4 布局/6 门户/6 触发区/32 节点/30 选项）、`portals` schema 与校验、只读 `GET /api/locations/:locationId/layout`、OpenAPI 与前端 `schema.d.ts` 同步；第 1 步审查修复（2026-12-23）：门户校验加固（与同布局 `triggerZones` 的 XZ/Y 重叠、`canReachBounds` 要求目标 Y 与玩家身体高度相交）、seed 布局漂移守卫比较前把缺省 `portals` 归一化为 `[]`（旧无 portals 行不再误判漂移）、seed 漂移集成测试按 id 定位 `layout_library_v4`；`npm run verify` 22 suites / 261 tests、`npm run test:integration` 3 suites / 43 tests、`npm run schema:check -- --test` 通过。
