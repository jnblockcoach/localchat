# LocalChat 2.0 开发文档

> **适用版本**：2.0-beta3（`2.0.0-beta.3`）
> **核心变化**：服务端从零重写，参数校验与错误处理成为架构级约束
> **兼容**：HTTP/WS 协议基本兼容，数据目录/环境变量与 1.7 一致

---

## 1. 架构总览

```
┌──────────────── 局域网 ────────────────┐
│  浏览器        CLI(TUI)      便携版      │
│    │ HTTP/WS     │ HTTP/WS     │ HTTP/WS│
│    └──────┬──────┴──────┬──────┘        │
│           ▼             ▼               │
│  ┌──────────────────────────────────┐   │
│  │ LocalChat 2.0 Server (Node.js)   │   │
│  │  app.js: 安全头/限流/静态/路由    │   │
│  │  validate.js: schema 校验         │   │
│  │  auth.js: 账号+IP 身份            │   │
│  │  routes → models → SQLite(WAL)   │   │
│  │  ws.js: 帧校验/认证/事件/心跳     │   │
│  │  errors.js: 统一错误边界          │   │
│  └──────────────┬───────────────────┘   │
│                 │ 可选（本机）            │
│        ┌────────▼────────┐              │
│        │ OpenClaw Gateway│ ← 扩展插件    │
│        └─────────────────┘              │
└─────────────────────────────────────────┘
```

- 单进程：HTTP/HTTPS + WS/WSS + SQLite；同步 DB API + WAL；
- 网页客户端、CLI TUI、便携版、OpenClaw 扩展均已分模块重写；
- 可选 OpenClaw 扩展：机器人账号 + 长回复分段 + 机器互联；
- CLI/便携版共享 `shared/client`、配置存储、地址解析与终端清洗，减少重复实现。

---

## 2. 目录结构

```
2.0-beta3/
├── server/
│   ├── index.js          # 启动：DB → 清理 → HTTP/WS → 监听
│   ├── app.js            # Express 装配（便于测试）
│   ├── config.js         # 常量/环境变量
│   ├── errors.js         # AppError / asyncHandler / 错误中间件 / 进程兜底
│   ├── validate.js       # 统一校验层（HTTP + WS）
│   ├── auth.js           # requireIdentity / requireLocal
│   ├── auth-utils.js     # IP 规范化/本机判断/归属校验
│   ├── origin.js         # 浏览器 Origin/Host 校验
│   ├── rate-limit.js     # 固定窗口限流
│   ├── sanitize.js       # 控制字符/不可见字符清洗
│   ├── quota.js          # 上传配额
│   ├── cleanup.js        # 孤儿文件清理
│   ├── logger.js         # 日志轮转
│   ├── db.js             # 表结构/索引/迁移/事务
│   ├── ws.js             # WebSocket 网关
│   ├── openclaw.js       # OpenClaw Gateway 探测/缓存
│   ├── models/           # users/friends/groups/messages/files/blocks/ai
│   ├── routes/           # users/friends/groups/messages/files/blocks/ai/cli
│   └── util/parse.js     # parseId（非 schema 场景）
├── public/               # 网页客户端：api/cache/ws/ui/groups/chat/ai/events/app
├── shared/               # CLI/便携共用：client/config-store/server-address/terminal
├── cli/                  # 完整 CLI：term/ 模块 + config/index/scan（client 为兼容入口）
├── portable/             # 便携版：index.js（client 为兼容入口）
├── extensions/           # OpenClaw 插件（config/api/inbound/gateway-manager/connector/plugin）
└── test/                 # 72 项单元 + 集成测试
```

---

## 3. 统一校验层（2.0 的核心）

### 3.1 设计目标

**业务代码永远不接触原始 `req.body/query/params` 或 WS 原始帧**。所有输入先经过 schema：

- 缺失/类型错误 → 统一 400；
- ID 必须严格正整数（拒绝 `"1abc"`、对象、数组、布尔、浮点、超长数字）；
- 字符串有长度/多行/控制字符清洗规则；
- 数组有元素类型与长度上限；
- 未知字段忽略（向前兼容）。

### 3.2 Schema 类型

| type | 说明 | 选项 |
|---|---|---|
| `id` | 正整数（1..15 位数字） | 必填 |
| `int` | 整数 | `min` / `max` / `default` |
| `string` | 字符串（自动清洗控制字符） | `min` / `max` / `multiline` / `acceptNumber` / `default` |
| `bool` | `true/false`（也接受 `"true"/"false"`） | — |
| `enum` | 枚举字符串 | `values` |
| `array` | 数组 | `items`（元素 schema）/ `max` / `default` |

通用：`required: false` + `default` 表示可选；空字符串按缺失处理（除非需要空值，用 `default: ''`）。

### 3.3 HTTP 用法

```js
router.post(
  '/add',
  rateLimit(config.RATE.friendAdd),
  validate({ body: { userId: { type: 'id' }, friendId: { type: 'id' } } }),
  requireIdentity({ field: 'userId' }),
  (req, res) => {
    const { userId, friendId } = req.data.body; // 只使用校验后的值
    // ...
  }
);
```

- `validate` 结果写入 `req.data.{body,query,params}`；
- `requireIdentity` 从 `req.data` 读取 claim，校验账号存在 + 来源 IP；
- 路由内抛 `AppError`（`badRequest/forbidden/notFound/...`）或普通异常，均由错误中间件统一处理。

### 3.4 WS 用法

```js
const MESSAGE_SCHEMAS = {
  private_msg: { receiverId: { type: 'id' }, content: { type: 'string', min: 1, max: 4000, multiline: true } },
};
// onFrame：JSON.parse → 必须为普通对象 → type 白名单 → 限流 → validateWs → handler
```

- `null`/数字/字符串/数组/未知 type 一律返回 `error`，不会进入业务；
- handler 内异常由 `onFrame` 的 try/catch 捕获，返回通用错误；
- 整个监听器有最外层兜底。

### 3.5 为什么这样能"止血"

1.x 的问题来自"校验散落在各路由 + 部分代码在 try 外"。2.0 把校验与错误处理变成**必经路径**：

- 新增路由若忘记 schema，参数不会被规范化 → 代码评审/测试矩阵可发现；
- 即使某处遗漏，错误边界保证 4xx/5xx 可控、进程不崩溃；
- 测试矩阵按"接口 × 字段 × 类型"覆盖，而不是只测正常路径。

---

## 4. 错误边界

| 层 | 机制 |
|---|---|
| 路由 | `AppError`（4xx）+ 统一错误中间件；5xx 仅返回「服务器内部错误」 |
| body-parser | 畸形 JSON → 400；超大 body → 413 |
| multer | 文件过大 → 413；类型/上传错误 → 400 |
| WS | 帧解析/对象校验/schema/限流/handler 全程 try/catch；未认证 5 秒错误限流 |
| 进程 | `uncaughtException` / `unhandledRejection` 记录日志（保持服务可用） |

日志包含真实错误与堆栈；响应不泄露 SQLite/内部细节。

---

## 5. 身份与安全

- 账号 = `IP-N`；AI = `openclaw-IP-N`；
- `requireIdentity`：账号存在 + 来源 IP 归属；缺失/非法 → 401，IP 不符 → 403；
- 本机 IP 免身份（运维/插件）；同 IP 多账号互信（设计边界）；
- 登录也校验 IP；AI 注册/互联发起仅服务器本机；
- 文件访问 = 上传者或"存在一条本人是相关方且未撤回的引用消息"；
- 拉黑双向；私聊需好友；群操作需成员/管理员；
- 上传：扩展名白名单、随机存储名、100MB、单用户/全站配额、失败清理；
- 限流：全局 300/min/IP；注册 30、登录 20、上传 20、加好友 30、AI 注册 5；WS 30 条/10s；帧上限 1MB；
- 来源：浏览器 WS/写请求校验 Origin/Host；未登录搜索仅本机 IP；`/me`、`/online` 需要身份；
- 字符清洗：C0 控制字符 + 双向/零宽/BOM 等不可见字符；
- 响应头：`nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy`、CSP、关闭 `X-Powered-By`；可选 HSTS。

---

## 6. 数据模型

| 表 | 说明 |
|---|---|
| `users` | 账号（ip/username/is_ai/display_id）；AI 全局唯一 |
| `friends` | 双向关系（pending/accepted） |
| `groups` / `group_members` | 群 / 成员与角色 |
| `messages` | 私聊/群聊消息、撤回状态、file_id |
| `files` | 上传元数据（存储名不对外） |
| `blocked_users` | 拉黑 |
| `group_mutes` | 群免打扰 |
| `ai_peers` | 机器互联（ip/status/token） |

索引：消息（type+sender/receiver、type+group、file_id）、好友、群成员、黑名单、免打扰、files.uploader_id。
迁移：`CREATE TABLE IF NOT EXISTS` + `ALTER TABLE` 增量补列 + 老 `users.ip UNIQUE` 事务重建（外键关闭/恢复、列探测、索引重建）。

---

## 7. 通信协议（与 1.7 基本一致）

### HTTP（`/api`）

- `users`：register/login/by-ip/update/search/me/online
- `health`：`/api/health` 轻量就绪探测（无鉴权，不返回用户数据）
- `friends`：add/accept/reject/list/pending/sent/delete
- `groups`：create/add-member/remove-member/announcement/transfer-admin/leave/toggle-mute/list/info/members/muted/delete
- `messages`：recall/private history/group history
- `files`：upload/download/info/preview
- `block`：block/unblock/list
- `ai`：status/register/workspace/interconnect/peers/accept/reject/disconnect
- `cli`：安装指引页

### WebSocket

上行：`auth`、`private_msg`、`group_msg`、`file_msg`、`recall`
下行：`authenticated`、`online_users`、`new_private_msg`、`new_group_msg`、`new_file_msg`、`msg_recalled`、`mention`、`friend_online/offline`、`friend_request`、`request_handled`、`new_friend`、`friend_removed`、`group_added/updated/removed/deleted`、`openclaw_request(_handled)`、`kicked`、`error`

错误码：400/401/403/404/413/429/500（500 仅通用文案）。

浏览器来源：WS 与写请求校验 Origin/Host；无 Origin 的 CLI/便携/插件保持兼容。
未登录搜索仅返回来源 IP 账号；`/me`、`/online` 需要身份参数。

---

## 8. 开发流程

### 8.1 启动与脚本

```bash
npm install
npm start            # 服务器
npm run localchat    # CLI
npm run portable     # 便携版
npm test             # 72 项测试
npm run lint         # ESLint（全栈 0 error）
npm run lint:fix     # ESLint 自动修复
npm run format       # Prettier
```

### 8.2 新增 HTTP 路由

1. 在 `server/routes/*.js` 定义 **body/query/params schema**；
2. 写操作挂 `rateLimit` + `requireIdentity`（或 `requireLocal`）；
3. handler 只读 `req.data`，抛 `AppError` 表达业务错误；
4. 需要通知客户端时调用 `server/ws.js` 导出的 notify 函数；
5. 在 `test/integration.test.js` 增加正常/越权/对象数组/边界用例。

### 8.3 新增 WS 消息

1. 在 `server/ws.js` 的 `MESSAGE_SCHEMAS` 增加 schema；
2. 在 `HANDLERS` 增加 handler；handler 只接收校验后的 payload；
3. 权限检查（认证/好友/成员/上传者）在 handler 内完成；
4. 下行事件命名 `snake_case`，客户端注册处理；
5. 补测试：正常路径 + 非对象 payload + 错误类型字段。

### 8.4 新增数据表

1. `server/db.js` 建表 SQL（索引/外键）；
2. 老库用 `ALTER TABLE … try/catch` 或事务重建；
3. 在 `server/models/` 增加封装（全参数化）；
4. 评估配额/清理/日志影响。

---

## 9. 测试体系

| 文件 | 覆盖 |
|---|---|
| `test/validate.test.js` | schema 类型/极值/对象数组/非对象输入/WS |
| `test/auth-utils.test.js` | IP 规范化/本机判断/归属 |
| `test/rate-limit.test.js` | 429、按 IP 聚合、桶上限 |
| `test/sanitize.test.js` | 控制字符/不可见字符 |
| `test/quota.test.js` | 单用户/全站配额 |
| `test/cleanup.test.js` | 孤儿清理、撤回边界 |
| `test/logger.test.js` | 日志轮转、请求日志开关 |
| `test/integration.test.js` | 账号/好友/私聊/群聊/消息/文件/校验矩阵/WS/AI/错误边界/来源校验/撤回脱敏/群成员控制/AI 互联 |
| `test/connector-reconnect.test.js` | 服务器宕机恢复后插件重连 |
| `test/reply-utils.test.js` | AI 长回复分段/节奏/截断 |
| `test/matrix.test.js` | **全接口 × 字段 × 类型自动矩阵**（HTTP+WS，进程存活） |
| `test/web-contract.test.js` | 前端 DOM 契约（ID/方法/API 引用） |
| `test/web-logic.test.js` | 前端纯逻辑（转义/Markdown/缓存/API 编码） |
| `test/cli-contract.test.js` | CLI 模块契约、27 命令、Client URL 构建、IPv6 参数 |
| `test/portable.test.js` | 便携版管道输入 E2E（登录/好友/对话/退出） |
| `test/extension-utils.test.js` | 扩展配置/URL/会话 key/回复分段/互联读取/kicked/账号名 |
| `test/tls.test.js` | HTTPS API、HSTS、WSS 认证（openssl 自签证书） |
| `test/startup.test.js` | 端口冲突时非 0 退出、不挂起 |
| `test/ipv6.test.js` | 默认双栈监听、`[::1]` 访问 |
| `test/migration.test.js` | 1.x `users.ip UNIQUE` 迁移与数据保留 |

```bash
npm test
node --test test/integration.test.js   # 单个
```

集成/矩阵测试启动真实服务器（端口 3299/3298）+ 临时数据目录，结束后清理；不污染项目目录。
测试依赖 Linux `127.0.0.x` 回环别名模拟多机。

---

## 10. 版本与发布

- 目录 `2.0-beta3` ↔ npm `2.0.0-beta.3`；子包（cli/portable/扩展）与 lock、clientVersion 同步；
- 发布检查：`npm test`、`npm run lint`、插件链路、校验矩阵、文档、版本号；
- 提交信息：`发布 2.0-beta3：摘要`；
- 2.0 后续：执行 `ACCEPTANCE.md` 人工验收；beta4 评估 Token/密码认证与 DM 配对；正式版验收。

---

## 11. 与 1.7 的差异

| 方面 | 1.7 | 2.0-beta3 |
|---|---|---|
| 服务端 | 迭代补丁，校验分散 | 从零重写，统一校验 + 错误边界 |
| 参数校验 | 逐路由 parseId/类型判断 | schema 声明式，HTTP/WS 统一 |
| 错误响应 | 部分泄露内部错误 | 5xx 仅通用文案 |
| 客户端 | 完整实现 | 网页/CLI/便携/扩展全部模块化重写；可选 TLS |
| 测试 | 46 项 | 72 项（新架构 + 全接口矩阵 + 前端/CLI 契约 + 便携 E2E + 扩展逻辑 + TLS + 启动/IPv6/迁移） |
| 数据 | `data/chat.db` | 同结构，自动迁移 |

---

**LocalChat 2.0-beta3 — 精简重构，行为保持 beta2。**
