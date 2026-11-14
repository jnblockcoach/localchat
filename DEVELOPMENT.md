# LocalChat 项目开发文档

> **适用版本**：1.7.0（正式版）
> **最后更新**：2026-11-01
> **面向读者**：参与本项目开发、审查、部署与维护的工程师
> **相关文档**：发布说明见 `1.7/RELEASE-NOTES.md`；历轮安全修复见 `1.7/` 下的 `SECURITY-FIXES.md`、`AUDIT-FIXES*.md`、`RC*-FIXES.md`

---

## 目录

1. [项目定位](#1-项目定位)
2. [技术栈与运行环境](#2-技术栈与运行环境)
3. [仓库结构与版本管理](#3-仓库结构与版本管理)
4. [系统架构](#4-系统架构)
5. [数据模型](#5-数据模型)
6. [身份与安全模型](#6-身份与安全模型)
7. [通信协议](#7-通信协议)
8. [客户端实现](#8-客户端实现)
9. [OpenClaw 扩展](#9-openclaw-扩展)
10. [开发工作流](#10-开发工作流)
11. [发布与运维](#11-发布与运维)
12. [质量演进史与经验教训](#12-质量演进史与经验教训)
13. [未来展望](#13-未来展望)
14. [附录](#14-附录)

---

## 1. 项目定位

### 1.1 是什么

LocalChat 是一个**纯局域网即时通讯系统**：在一台机器上启动 Node.js 服务端，局域网内其他设备通过浏览器、完整命令行（TUI）或轻量便携版接入，完成账号、好友、私聊、群聊、文件传输与 AI 助理对话。

设计取向：

- **零外部依赖基础设施**：不需要 MySQL/Redis/消息队列，SQLite 内置于 Node（`node:sqlite`），前端无框架；
- **部署极简**：`npm install && npm start` 即完成部署，数据与日志都在项目目录内；
- **身份即网络位置**：账号 = `IP-序号`，天然契合局域网、免密码；
- **三端一致**：网页版、完整 CLI、便携版共享同一套 HTTP/WS 协议与显示规则；
- **AI 可插拔**：通过 OpenClaw Channel 插件把 AI 助理作为普通账号接入（`openclaw-IP-N`）。

### 1.2 目标与非目标

| 目标 | 非目标（当前阶段） |
|---|---|
| 局域网内零配置通信 | 公网/跨 NAT 部署 |
| 轻量、可审计、易二次开发 | 大规模并发（万级在线） |
| 明确的安全边界与最小攻击面 | 端到端加密 |
| 三端体验一致、离线可恢复 | 移动端原生 App |
| AI 助理可接入、可互联 | 多租户/SaaS 化 |

### 1.3 核心能力

- **账号**：注册、按 ID/昵称登录、同设备多账号、IP-序号显示、AI 账号独立 ID；
- **好友**：搜索（IP/昵称）、请求/接受/拒绝、删除、拉黑（双向生效）；
- **私聊**：实时消息、历史、撤回（2 分钟）、多行消息、@提及（群聊）；
- **群聊**：创建、成员管理、公告、免打扰、转让、解散；成员变更实时通知；
- **文件**：图片/音视频内嵌预览、md/txt 在线渲染、下载、大小/类型/配额限制；
- **在线状态**：好友上下线、在线主机列表、多端登录互踢；
- **AI**：OpenClaw 机器人账号、私聊/群聊 @ 回复、长回复分段、机器互联（token）；
- **可靠性**：断线重连与消息补偿、心跳、限流、日志轮转、孤儿文件清理。

---

## 2. 技术栈与运行环境

### 2.1 技术栈

| 层 | 选型 | 说明 |
|---|---|---|
| 运行时 | **Node.js 22+**（推荐 24 LTS） | 使用内置 `node:sqlite`，无需编译原生模块 |
| HTTP | **Express 4** | 路由、静态资源、JSON 解析、错误中间件 |
| 实时通信 | **ws** | 原生 WebSocket，服务端/客户端共用 |
| 数据库 | **node:sqlite（SQLite）** | WAL 模式、外键约束、同步 API |
| 文件上传 | **multer** | 磁盘存储、100MB 上限、扩展名白名单 |
| CLI | **terminal-kit** | 全屏 TUI、键盘导航 |
| 终端着色 | **chalk** | 便携版/CLI 输出 |
| 前端 | **原生 HTML/CSS/JS** | 无框架、无构建步骤 |
| 质量工具 | **ESLint 8 + Prettier 3 + node:test** | lint/格式化/单元与集成测试 |
| AI 接入 | **OpenClaw Channel 插件（ESM）** | 独立目录、可选安装 |

### 2.2 运行环境与默认值

| 项 | 默认值 | 可配置 |
|---|---|---|
| 监听地址 | `0.0.0.0` | 否（代码常量） |
| 端口 | `3000` | `PORT` |
| 数据目录 | `<项目>/data` | `LOCALCHAT_DATA_DIR` |
| 数据库 | `data/chat.db`（WAL） | 随数据目录 |
| 上传目录 | `data/files/` | 随数据目录 |
| 日志目录 | `<项目>/logs` | 随数据目录（`data/logs`） |
| 前端静态目录 | `public/` | 否 |

### 2.3 依赖哲学

- 运行依赖仅 5 个（express/ws/multer/terminal-kit/chalk），升级面小；
- 前端零依赖、零构建，便于审计与离线部署；
- 测试仅用 `node:test`，不引入测试框架；
- 数据库不引入 ORM，SQL 直接写在 `server/models/*`，全部参数化。

---

## 3. 仓库结构与版本管理

### 3.1 "目录即版本" 模型

本仓库**不使用 git 分支/tag 管理版本**，而是每个版本一个**完整自包含目录**：

```
localchat/
├── README.md              # 仓库入口，指向最新正式版
├── 1.0alpha/ … 1.7/       # 34 个历史版本快照（源码 + node_modules 本地存在但被 git 忽略）
└── …
```

- 每个版本目录包含完整的 server/public/cli/portable/extensions/test/文档；
- git 只跟踪源码（`node_modules/`、`data/`、`logs/` 由各目录 `.gitignore` 排除）；
- 发布 = 复制上一版目录 + 改版本号 + 增量修改，因此**任意历史版本都可独立运行与审计**。

### 3.2 版本号命名规则

**目录名**：`主版本.次版本[.修订号][阶段][序号]`
**npm version**：语义化版本，补全补丁号、阶段序号用点号。

| 目录 | package.json | 含义 |
|---|---|---|
| `1.0alpha` | `1.0.0` | 初始原型（历史遗留，未带 alpha 标识） |
| `1.1beta` … `1.4.1beta` | `1.1.0-beta` … `1.4.1-beta` | 早期功能迭代（beta 不设序号） |
| `1.5` / `1.6` / `1.6.1` / `1.7` | `1.5.0` / `1.6.0` / `1.6.1` / `1.7.0` | 正式版（无后缀） |
| `1.6-snapshotN` / `1.7-snapshotN` | `1.6.0-snapshot.N` / `1.7.0-snapshot.N` | 开发期内部快照（每个功能批次一版） |
| `1.7-previewN` | `1.7.0-preview.N` | 对外预发布（功能冻结、审查修复） |
| `1.7-rcN` | `1.7.0-rc.N` | 发布候选（仅修发布阻断问题） |

阶段演进：`alpha → beta →（正式版）`；新一轮开发：`snapshot → preview → rc → 正式版`。

**同步要求**：根 `package.json`、`cli/package.json`、`portable/package.json`、`extensions/*/package.json`、两个 `package-lock.json`、扩展 `clientVersion` 必须完全一致。

### 3.3 发布流程（约定）

1. **开发**：复制当前版本目录 → 新版本名；改 6 处版本号；
2. **修改**：功能/修复 + 更新测试 + 更新文档；
3. **验证**：`npm test`、`npm run lint`、插件链路测试、必要的畸形输入扫描；
4. **提交**：提交信息统一为 `发布 X.Y[-stageN]：摘要`（或 `新增 …` / `修复 …`）；
5. **文档**：每轮重大修复在版本目录新增修复说明（如 `SECURITY-FIXES.md`、`AUDIT-FIXES.md`、`RC-FIXES.md`），并在根 README 更新版本历史。

### 3.4 文档体系

| 文档 | 作用 |
|---|---|
| `README.md`（根） | 仓库入口、最新版本、版本历史、快速开始 |
| `<版本>/README.md` | 该版本的功能与使用说明 |
| `<版本>/SECURITY-FIXES.md` | 1.7-preview5 读接口鉴权大修（Z1-Z5） |
| `<版本>/AUDIT-FIXES.md` | 1.7-preview6 全量审查（H/M/L） |
| `<版本>/AUDIT-FIXES-2.md` | 1.7-preview7 第二轮审查（R1-R25） |
| `<版本>/RC-FIXES.md` / `RC2-FIXES.md` / `RC3-FIXES.md` | rc1/rc2/rc3 收尾修复（F/G/K） |
| `<版本>/RELEASE-NOTES.md` | 正式版发布说明与止血修复（C1/K2/S1/S2/S3） |
| `DEVELOPMENT.md`（本文件） | 开发、架构、流程与展望 |

### 3.5 版本时间线（简表）

| 时间 | 版本 | 里程碑 |
|---|---|---|
| 2026-06 | 1.0alpha / 1.1beta | 原型；命令行版 |
| 2026-08 | 1.2beta–1.4.1beta | 群聊/文件/拉黑/便携版；安全审查 |
| 2026-08 | 1.5 / 1.6 / 1.6.1 | 正式版；CLI 导航；IP-序号账号 |
| 2026-08 | 1.7-snapshot1..9 | OpenClaw AI 接入、IP 身份验证、机器互联 |
| 2026-08~10 | 1.7-preview1..7 | 预发布；两轮全量安全审查 |
| 2026-10 | 1.7-rc1..3 | 发布候选；残余问题收尾 |
| 2026-10-18 | **1.7.0** | 正式版（含发布前止血 C1/K2/S1） |

---

## 4. 系统架构

### 4.1 总览

```
┌───────────────────────────── 局域网 ─────────────────────────────┐
│                                                                  │
│  浏览器 (public/)          CLI (terminal-kit)      便携版          │
│      │ HTTP + WS               │ HTTP + WS           │ HTTP + WS  │
│      └──────────────┬──────────┴──────────┬──────────┘            │
│                     ▼                     ▼                       │
│         ┌──────────────────────────────────────────┐              │
│         │        LocalChat Server (Node.js)        │              │
│         │  Express 路由 ── 鉴权/限流/校验中间件      │              │
│         │  WebSocket 网关（认证/心跳/消息路由）      │              │
│         │  Models（SQL 参数化）                     │              │
│         │  SQLite（WAL） + data/files               │              │
│         └──────────────────┬───────────────────────┘              │
│                            │ 可选：本机 WS/HTTP                    │
│                  ┌─────────▼─────────┐                            │
│                  │ OpenClaw Gateway  │ ← Channel 插件（ESM）       │
│                  │  (AI / LLM)       │                            │
│                  └───────────────────┘                            │
└──────────────────────────────────────────────────────────────────┘
```

### 4.2 进程与部署模型

- **单进程**：HTTP + WebSocket + SQLite 同进程；SQLite 同步 API + WAL，天然串行化写；
- **单机部署**：服务器与数据同机；客户端可为局域网任意设备；
- **本机信任**：服务器本机 IP 发起的请求免身份校验（运维/插件）；
- **可选 AI**：OpenClaw Gateway 与本插件同机运行，通过本机 HTTP/WS 与服务器交互；
- **无横向扩展**：不支持多实例共享 SQLite；如需扩展需改数据库与消息总线（见未来展望）。

### 4.3 服务端分层

| 文件/目录 | 职责 |
|---|---|
| `server/index.js` | 启动、Express 装配、安全响应头、全局限流、统一错误中间件、进程级兜底、WS 服务器创建（`maxPayload` 1MB） |
| `server/db.js` | SQLite 初始化、建表/索引、WAL/外键、老库迁移 |
| `server/logger.js` | 控制台 + 文件日志、大小轮转、7 天保留、请求日志开关 |
| `server/middleware/auth.js` | IP 身份验证 `requireOwnership`（fail-closed）、`verifyAuthIp`、IP 规范化 |
| `server/middleware/rateLimit.js` | 固定窗口限流（全局按 IP / 路由按 path，桶上限 + 摊销清理） |
| `server/sanitize.js` | 控制字符 / 不可见字符清理（防终端注入、显示欺骗） |
| `server/util/parse.js` | 严格正整数 ID 解析 `parseId` |
| `server/quota.js` | 单用户/全站上传配额 |
| `server/cleanup.js` | 孤儿文件清理（启动 + 每 24h） |
| `server/websocket.js` | WS 连接生命周期、认证、消息路由、心跳、限流、下行通知 |
| `server/models/*.js` | user/friend/group/message/block/file 的 SQL 封装（全参数化） |
| `server/routes/*.js` | REST API：user/friend/group/message/block/file/ai/cli |
| `public/` | 网页客户端（api/cache/ws/ui/app + HTML/CSS） |
| `cli/` | 完整 TUI 客户端（term.js/client.js/scan.js/config.js） |
| `portable/` | 行式便携客户端 |
| `extensions/openclaw-channel-localchat/` | OpenClaw 频道插件（connector/gateway-client/plugin/reply-utils） |
| `test/` | node:test 单元 + 集成测试 |

### 4.4 典型数据流

**HTTP 写请求**
```
Client → Express → 安全头 → 全局限流 → JSON 解析
       → 路由级限流 → requireOwnership（IP↔账号）
       → 参数严格校验（parseId/类型/长度）
       → Model（SQL 参数化） → SQLite
       → 通知（WS 事件）→ 响应 JSON
```

**WS 私聊**
```
A 连接 → auth(userId) → verifyAuthIp → clients.set(userId, ws)
A 发 private_msg → 校验对象/长度/好友/拉黑
→ messages INSERT → 查 B 连接 → B 收 new_private_msg
→ 回显给 A（发送端立即显示）
```

**文件消息**
```
上传：POST /api/files/upload?uploaderId=…（先鉴权再 multer）→ 配额检查 → files INSERT
发送：WS file_msg（仅允许上传者）→ messages INSERT → 推送 new_file_msg
下载：GET /api/files/:id/download?userId=… → 上传者或相关方 → sendFile/download
```

**AI 回复**
```
用户私聊/群聊 @ → LocalChat WS → 插件 connector → Gateway chat.send
→ assistant 事件流 → 汇总文本 → splitReply 分段（≤4000 字/段，按限流节奏）
→ connector 以机器人账号发回 LocalChat → 普通消息链路
```

---

## 5. 数据模型

### 5.1 表结构

| 表 | 关键字段 | 说明 |
|---|---|---|
| `users` | id, ip, username, is_ai, display_id, created_at | 账号；`display_id` 仅 AI（`openclaw-IP-N`）；AI 全局唯一（部分唯一索引） |
| `friends` | user_id, friend_id, status(pending/accepted) | 双向关系；接受时写双向 accepted |
| `groups` | id, name, creator_id, announcement | 群 |
| `group_members` | group_id, user_id, role(member/admin) | 成员与角色 |
| `messages` | id, type(private/group), sender_id, receiver_id, group_id, content, status(sent/recalled), file_id | 消息；文件消息 content=文件名 |
| `blocked_users` | user_id, blocked_user_id | 拉黑（发送时双向拦截） |
| `files` | id, original_name, stored_name, mime_type, size, uploader_id | 上传文件元数据 |
| `group_mutes` | user_id, group_id | 群免打扰 |
| `ai_peers` | ip(UNIQUE), status(pending/accepted), token | 机器互联 |

### 5.2 索引与约束

- 消息：`(type, sender_id, receiver_id)`、`(type, group_id)`、`file_id`；
- 好友：`user_id`；群成员：`group_id`、`user_id`；黑名单/免打扰：`user_id`；
- 文件：`uploader_id`（配额统计）；
- 外键：`PRAGMA foreign_keys = ON`；消息/文件/成员关系均受约束；
- AI 唯一：`CREATE UNIQUE INDEX … ON users(is_ai) WHERE is_ai = 1`。

### 5.3 迁移策略

- 启动时 `CREATE TABLE IF NOT EXISTS` + `ALTER TABLE … try/catch` 增量补列（`messages.file_id`、`groups.announcement`、`group_members.role`、`users.is_ai/display_id`）；
- 老库 `users.ip UNIQUE` 自动重建表：关闭外键 + 事务 + 列探测 + 重建索引（失败回滚，不丢数据）；
- 迁移逻辑在 `server/db.js`，升级前建议备份 `data/`。

### 5.4 数据目录

```
data/
├── chat.db        # SQLite（WAL：chat.db-wal / chat.db-shm）
└── files/         # 上传文件（随机存储名 + 原扩展名）
logs/
└── server-YYYY-MM-DD.log          # 当前日志（5MB 轮转）
    server-YYYY-MM-DD-N-ts.log     # 轮转历史（保留 7 天）
```

---

## 6. 身份与安全模型

### 6.1 身份模型

- **账号 = `IP-序号`**：注册时记录来源 IP；同一 IP 可注册多个账号，序号按注册顺序；
- **AI 账号 = `openclaw-IP-N`**：独立 ID 体系，不占普通用户序号，全局唯一；
- **无密码/无会话**：客户端在每次请求中携带 `userId`（HTTP query/body、WS auth）；
- **身份校验 = 账号存在 + 来源 IP 归属**。

### 6.2 `requireOwnership` 语义（fail-closed）

| 来源 | 声明 userId | 结果 |
|---|---|---|
| 远端 | 缺失/空 | 401 |
| 远端 | 非法/不存在 | 401 |
| 远端 | 账号归属其他 IP | 403 |
| 远端 | 账号归属本 IP | ✅ 放行，写 `req.authUserId` |
| 服务器本机 | 任意（含缺失） | ✅ 放行（本机信任） |
| 内部异常 | — | 403（拒绝，不放行） |

- 本机 IP = `127.0.0.1` / `::1` / 服务器所有网卡地址；
- 同 IP 多账号互信是设计约束（局域网 IP 身份体系）；
- WS 认证同样校验来源 IP，未认证连接 30 秒超时断开。

### 6.3 权限矩阵（摘要）

| 资源 | 读 | 写 |
|---|---|---|
| 好友列表/请求/黑名单 | 仅本人（IP 校验） | 仅本人；目标必须存在 |
| 私聊历史 | 对话双方 + IP 校验 | 仅好友；拉黑双向拦截 |
| 群信息/成员/免打扰 | 群成员 | 管理员/创建者（分级） |
| 群历史 | 群成员 | 群成员；@提及 |
| 文件下载/预览/信息 | 上传者或消息相关方（EXISTS 语义） | 仅上传者可发送该文件 |
| AI 状态/Workspace | 本机或 AI 好友 | 注册仅限服务器本机 |
| 互联列表 | 本机或 AI 好友 | 目标 IP 账号（accept/reject/disconnect） |

### 6.4 防护清单

- **SQL**：全部参数化；LIKE 通配符转义；
- **XSS**：前端统一 `escapeHtml`（含引号，属性安全）；Markdown 链接经 `new URL()` + 协议白名单；AI Workspace 内容用 `textContent`；
- **输入**：`parseId` 严格 ID、类型/长度校验、控制字符与不可见字符剥离、WS payload 必须为非 null 普通对象；
- **上传**：扩展名白名单、随机存储名、100MB 上限、先鉴权后落盘、失败清理、单用户/全站配额；
- **限流**：全局 300/min/IP；注册 30、登录 20、上传 20、加好友 30、AI 注册 5；WS 30 条/10s；
- **错误边界**：WS 监听器整体 try/catch；Express 统一错误中间件；500 不泄露内部信息；进程级 `uncaughtException`/`unhandledRejection` 兜底；
- **传输/头**：`nosniff`、`X-Frame-Options: DENY`、`Referrer-Policy`、CSP（兼容内联脚本）、关闭 `X-Powered-By`、禁用 ETag；
- **数据**：WAL、外键、日志轮转（5MB/7 天）、孤儿文件清理（7 天）、旧库迁移事务化。

### 6.5 已知边界（非缺陷）

- 无 TLS，局域网明文；
- 同 IP 多账号互信（同机用户可互相操作账号）；
- 服务器本机免身份（本机进程可直读数据库，信任模型如此）；
- 不支持公网/NAT 穿透；IP 变更后原账号无法登录（可重新注册）。

---

## 7. 通信协议

### 7.1 HTTP API（`/api`）

> 所有写接口均需携带操作者 `userId`（body 或 query），并经过 IP 归属校验。未特别说明时响应为 JSON。

**用户 `/api/users`**

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/register` | 注册（`username`，限 30/min） |
| POST | `/login` | 登录校验（`id`，支持 `openclaw-*`，限 20/min） |
| GET | `/by-ip` | 本机已有账号（按来源 IP） |
| PUT | `/update` | 改名（`id`,`username`） |
| GET | `/search?q=` | 搜索用户（IP/昵称，最多 20 条） |
| GET | `/me?id=` | 公开资料（id/ip/username/…） |
| GET | `/online` | 在线用户列表（公开，供局域网扫描） |

**好友 `/api/friends`**

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/add` | 添加（AI 直接成为好友；目标必须存在） |
| POST | `/accept` / `/reject` | 接受/拒绝请求 |
| GET | `/` `/pending` `/sent` | 好友/待处理/已发送 |
| DELETE | `/` | 删除好友（`friendId` 严格校验） |

**群聊 `/api/groups`**

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/create` | 创建（`name`,`creatorId`,`memberIds[]`） |
| POST | `/add-member` `/remove-member` | 管理员操作（全部 ID 严格校验） |
| POST | `/announcement` | 公告（仅创建者） |
| POST | `/transfer-admin` | 转让（仅创建者 → 群成员） |
| POST | `/toggle-mute` | 免打扰 |
| GET | `/` `/:id` `/:id/members` `/:id/muted` | 列表/信息/成员/免打扰状态 |
| DELETE | `/:id` | 解散（仅创建者） |

**消息 `/api/messages`**

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/recall` | 撤回（2 分钟内，仅发送者，重复撤回拒绝） |
| GET | `/private/:u1/:u2?limit&offset` | 私聊历史（限 1..200，负数被夹取） |
| GET | `/group/:gid?limit&offset` | 群历史（仅成员） |

**拉黑 `/api/block`**：`POST /block`、`POST /unblock`、`GET /`

**文件 `/api/files`**

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/upload?uploaderId=` | 先鉴权后落盘；100MB；白名单；配额 |
| GET | `/:id/download` `/:id/info` `/:id/preview` | 上传者/相关方；预览支持图片、md/txt、mp3/wav/mp4 |

**AI `/api/ai`**

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/status` | 本机 OpenClaw + 已注册 AI（远端需好友） |
| POST | `/register` | 注册 AI（仅服务器本机，限 5/min） |
| GET | `/workspace?file=` | AI Workspace 只读（仅 AI 好友；拒绝 symlink） |
| POST | `/interconnect` | 发起机器互联（仅本机；目标 IP 合法且运行 OpenClaw） |
| GET | `/peers` | 互联列表（本机含 token；远端需 AI 好友且剥离 token） |
| POST | `/interconnect/accept|reject|disconnect` | 目标 IP 账号操作 |

**其他**：`GET /cli`（CLI 安装指引页）。

### 7.2 WebSocket 协议

**连接与认证**

1. 客户端连接 `ws://host:port/`；
2. 30 秒内发送 `{"type":"auth","userId":N}`；
3. 服务端校验账号存在 + 来源 IP 归属 → `{"type":"authenticated","userId":N}` + `online_users`；
4. 同账号重复登录：旧连接收 `kicked` 后被关闭；同一连接重复认证其他账号被拒绝。

**上行消息（客户端 → 服务端）**

| type | 字段 | 说明 |
|---|---|---|
| `auth` | `userId` | 认证 |
| `private_msg` | `receiverId`, `content` | 私聊（仅好友；≤4000 字） |
| `group_msg` | `groupId`, `content` | 群聊（成员；≤4000 字；支持 `@用户名`） |
| `file_msg` | `receiverId`/`groupId`, `fileId` | 文件消息（仅上传者） |
| `recall` | `messageId` | 撤回 |

**下行事件（服务端 → 客户端）**

| 事件 | 说明 |
|---|---|
| `authenticated` / `online_users` | 认证成功 / 在线列表 |
| `new_private_msg` / `new_group_msg` / `new_file_msg` | 新消息（含发送者回显） |
| `msg_recalled` | 撤回通知 |
| `mention` | 群聊 @ 提醒 |
| `friend_online` / `friend_offline` | 好友上下线 |
| `friend_request` / `request_handled` / `new_friend` / `friend_removed` | 好友事件 |
| `group_added` / `group_removed` / `group_deleted` | 群成员/解散事件 |
| `openclaw_request` / `openclaw_request_handled` | 机器互联请求/处理 |
| `kicked` | 被其他设备顶替 |
| `error` | 业务/协议错误（`message`） |

**可靠性参数**

| 项 | 值 |
|---|---|
| 未认证超时 | 30s |
| 心跳 | 30s ping/pong |
| 单帧上限 | 1MB（`maxPayload`） |
| 消息频率 | 30 条/10s/连接 |
| 消息长度 | ≤4000 字 |
| 重连 | 客户端 3s 后自动重连；插件按 5s 退避（服务器不可达时持续重试） |

### 7.3 错误与状态码约定

| 状态 | 含义 |
|---|---|
| 400 | 参数缺失/非法（含严格 ID、类型、长度） |
| 401 | 缺少/非法/不存在的身份 |
| 403 | 身份 IP 不符、权限不足、拉黑、非好友 |
| 404 | 用户/群/请求/文件不存在 |
| 413 | 上传超出大小或配额 |
| 429 | 触发限流（含 `Retry-After`） |
| 500 | 服务器内部错误（仅返回通用文案，细节进日志） |

---

## 8. 客户端实现

### 8.1 网页版（`public/`）

| 文件 | 职责 |
|---|---|
| `index.html` | 页面骨架、登录/主界面/各类弹窗 |
| `css/style.css` | 全部样式（无外部资源，CSP 友好） |
| `js/api.js` | REST 封装（统一带 userId） |
| `js/ws.js` | WebSocket 连接、认证、重连、事件分发 |
| `js/cache.js` | localStorage 缓存（按账号隔离、版本迁移、登出清理） |
| `js/ui.js` | 渲染（侧栏/消息/文件/Markdown）、转义、时间格式化 |
| `js/app.js` | 业务编排：登录/好友/群/文件/AI/通知/状态管理 |

要点：

- **XSS**：所有用户数据经 `escapeHtml`（转义 `& < > " '`）；Markdown 链接经 URL 解析 + 协议白名单；
- **状态隔离**：缓存 key 为 `chat_cache_<uid>_<type>_<id>`；登出/被顶替清理该账号缓存；
- **并发**：`loadChatView` 使用令牌防止旧响应覆盖新会话；上传前固定目标会话；
- **重连**：断线 3 秒重连；重连成功重新拉取当前会话历史；`kicked` 后回登录页并刷新。

### 8.2 完整命令行版（`cli/`）

| 文件 | 职责 |
|---|---|
| `index.js` | 参数解析（`--server/--port`）、启动 |
| `config.js` | `~/.localchat/config.json`（连接成功才保存） |
| `client.js` | HTTP + WS 客户端（仅 GET 自动重试） |
| `term.js` | terminal-kit TUI：选择模式 + 命令模式、消息渲染、26 个斜杠命令 |
| `scan.js` | 局域网 /24 扫描（探测 `/api/users/online`） |

交互：

- **选择模式（默认）**：`←→` 切标签 → `Enter` → `↑↓` 选择 → `Enter` 进入；`R` 好友请求、`W` AI、`G` 建群、`H` 快捷键；
- **命令模式**：`Ctrl+E` 切换，支持 `/help`、`/msg`、`/groupmsg`、`/send`、`/announce` 等 26 个命令；
- **安全渲染**：`_put` 统一剥离控制字符，防止终端注入；中文按显示宽度对齐；
- **断线**：3 秒重连并重新拉取当前会话历史。

### 8.3 便携版（`portable/`）

- 行式交互（readline），仅好友对话/添加好友/请求；
- 支持本机账号选择、断线补偿、撤回显示、控制字符清理；
- 适合快速排障与低带宽环境。

### 8.4 三端一致性约定

- 身份显示：普通账号 `IP-N`，AI 账号 `openclaw-IP-N`；
- 所有请求携带 `userId`；错误统一展示 `{ error }`；
- 文件上传必须带 `?uploaderId=`；
- 时间：服务端 UTC，客户端转本地时间；
- 消息长度、文件类型、撤回时限与 Web 端一致。

---

## 9. OpenClaw 扩展

### 9.1 组件

| 文件 | 职责 |
|---|---|
| `connector.js` | 与 LocalChat 的 HTTP/WS 连接核心：发现 AI 账号、认证、收发、@ 过滤、重连退避（服务器不可达时持续 5s 重试） |
| `gateway-client.js` | OpenClaw Gateway 客户端：`chat.send` RPC + assistant 事件流，会话串行队列、180s 兜底、断线拒绝挂起 |
| `plugin.js` | OpenClaw Channel 插件：`startAccount/stopAccount`、Gateway 连接与互联切换轮询、inbound → AI → outbound |
| `reply-utils.js` | 长回复分段（≤4000 字/段）、分段节奏（每 25 段停 10.5s，避开 WS 限流）、截断提示安全写入 |
| `index.js` / `openclaw.plugin.json` | 插件入口与配置 schema |

### 9.2 生命周期

```
OpenClaw 启动插件 → startAccount
  → 连接本机 Gateway（优先已互联的远程 Gateway）
  → connector.start()：GET /api/ai/status 发现 AI 账号（本机免登录）
  → WS 认证（AI 账号）→ 监听 new_private_msg / new_group_msg
  → 私聊或群聊 @ → Gateway chat.send → assistant 流 → splitReply → 发回 LocalChat
  → WS 断开：3s 后 _safeReconnect（不可达则 5s 退避持续重试）
  → 互联配置每 30s 轮询，确认/断开后自动切换 Gateway
```

### 9.3 配置（OpenClaw）

| 键 | 说明 |
|---|---|
| `serverUrl` | LocalChat 地址（必填） |
| `botUserId` | AI 账号 ID（留空由服务器端已手工注册的账号决定） |
| `botUsername` | 群聊 @ 触发名（默认 `AI助手`） |
| `mentionOnly` | 群聊仅 @ 时响应（默认 true） |

### 9.4 测试

```bash
cd extensions/openclaw-channel-localchat
npm install
npm run test:connector -- http://127.0.0.1:3000   # 13 项：注册/好友/私聊/群聊@/回复/停止
```

前置条件：LocalChat 服务器运行；服务器本机运行 OpenClaw 或已注册 AI 账号（脚本会尝试本机注册）。

---

## 10. 开发工作流

### 10.1 环境准备

```bash
cd 1.7
npm install          # 首次
npm start            # 服务器（默认 3000）
npm run localchat    # 完整 CLI
npm run portable     # 便携版
```

- 建议 Node 24 LTS；`node:sqlite` 需要 Node 22+；
- 测试套件使用 Linux `127.0.0.x` 回环别名模拟多机（macOS/Windows 需调整或跳过相关用例）。

### 10.2 常用脚本

| 命令 | 作用 |
|---|---|
| `npm start` | 启动服务器 |
| `npm run localchat` | 完整 CLI |
| `npm run portable` | 便携版 |
| `npm run lint` | ESLint（自动修复） |
| `npm test` | 全部 node:test 用例（46 项） |
| `npm run format` | Prettier 格式化 |

### 10.3 环境变量

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | 3000 | 服务器端口 |
| `LOCALCHAT_DATA_DIR` | `<项目>/data` | 数据/日志目录（测试用临时目录） |
| `LOCALCHAT_USER_QUOTA_MB` | 500 | 单用户上传总量 |
| `LOCALCHAT_TOTAL_QUOTA_MB` | 5120 | 全站上传总量 |
| `LOCALCHAT_LOG_MAX_MB` / `LOCALCHAT_LOG_MAX_BYTES` | 5MB | 日志轮转阈值 |
| `LOCALCHAT_LOG_REQUESTS` | 开启 | 设为 `0` 关闭逐请求日志 |

### 10.4 代码规范

- ESLint（`eslint:recommended` + 单引号/分号警告）与 Prettier（单引号、2 空格、100 列）；
- 服务端 CommonJS；扩展为纯 ESM；前端为全局脚本（`window.API/UI/WS/CACHE/APP`）；
- 错误处理：路由 try/catch + `logger.error` + 通用 500 文案；WS 监听器整体 try/catch；
- 日志：不打印敏感数据（无密码）；用户输入不直接拼日志换行；
- 注释：解释"为什么"而非"是什么"；安全相关改动必须写明威胁与边界。

### 10.5 新增功能步骤

**新增 HTTP 路由**
1. 在 `server/routes/*.js` 注册路由；
2. 写操作挂 `requireOwnership` + 路由级 `rateLimit`；
3. 所有 ID 用 `parseId`，字符串做类型/长度校验，公告等可多行文本用 `stripControl`；
4. 业务错误返回 4xx；内部异常记录日志后返回通用 500；
5. 在 `test/integration.test.js` 增加正常/越权/畸形输入用例。

**新增 WS 消息类型**
1. 在 `server/websocket.js` 的 switch 中注册 handler；
2. 校验 `data` 已为对象、字段类型、长度、权限（成员/好友/上传者）；
3. 下行事件命名使用 `snake_case`，客户端在 `app.js`/`term.js` 注册处理；
4. 补集成测试（含非法 payload 不崩溃）。

**新增数据表**
1. 在 `server/db.js` 的建表 SQL 中添加（含索引/外键）；
2. 老库迁移用 `ALTER TABLE … try/catch` 或事务重建；
3. 在 `server/models/` 增加封装（全参数化）；
4. 考虑配额/清理/日志影响。

**新增客户端功能**
1. 先改 `public/js/api.js` 或 `ws.js` 协议层；
2. 再改 `ui.js` 渲染（所有用户数据必须 `escapeHtml`）；
3. 最后在 `app.js` 编排状态与错误处理；
4. CLI/便携版同步协议与显示规则。

### 10.6 测试体系

| 文件 | 覆盖 |
|---|---|
| `test/auth.test.js` | 鉴权中间件 fail-closed 语义（9） |
| `test/integration.test.js` | 真实服务器 + HTTP/WS 全链路、越权、畸形输入、C1/K2/S1 等（22） |
| `test/connector-reconnect.test.js` | 服务器宕机恢复后插件自动重连（1） |
| `test/cleanup.test.js` | 孤儿文件清理、异常时间撤回、重复撤回（3） |
| `test/rate-limit.test.js` | 429、桶上限、洪泛后限流仍生效（3） |
| `test/reply-utils.test.js` | 分段不丢内容、截断上限、节奏仿真、限流窗口仿真（4） |
| `test/quota.test.js` | 单用户/全站配额（1） |
| `test/logger.test.js` | 日志轮转、请求日志开关（2） |
| `test/sanitize.test.js` | 控制字符/不可见字符（1） |

运行：

```bash
npm test                 # 全部
node --test test/integration.test.js   # 单个
```

集成测试会启动真实服务器（端口 3198/3199）并使用临时数据目录，结束后清理；不会污染项目目录。

### 10.7 调试技巧

- **隔离数据**：`LOCALCHAT_DATA_DIR=/tmp/lc-debug npm start`；
- **模拟异地来源**：`curl --interface 127.0.0.2 ...`（Linux）；
- **WS 调试**：用 `ws` 客户端发送 `auth` / `private_msg` 等帧；
- **日志**：`logs/server-*.log`；`LOCALCHAT_LOG_REQUESTS=0` 降低噪声；
- **端口冲突**：`PORT=3100 npm start`；
- **旧库验证**：复制 `data/` 到临时目录后启动，观察迁移日志。

---

## 11. 发布与运维

### 11.1 发布检查清单

- [ ] 版本号 6 处一致（根/cli/portable/扩展/两个 lock + clientVersion）
- [ ] `npm test` 全过；`npm run lint` 0 error
- [ ] 插件链路 13 项通过（如涉及扩展）
- [ ] 畸形输入扫描：无 5xx、无 ERROR、进程存活
- [ ] 关键安全回归：WS 非对象 payload、对象/数组 ID、数组 query、跨 IP 登录
- [ ] 文档：修复说明/发布说明、README 版本与历史
- [ ] 数据目录/日志/`node_modules` 未入库
- [ ] 提交信息符合 `发布 X：摘要`

### 11.2 数据与备份

- 备份：停止服务后复制 `data/`（或 SQLite 在线备份）；上传文件在 `data/files/`；
- 升级：替换版本目录 → 指向同一 `data/`（或复制）→ 启动自动迁移；
- 回滚：保留上一版本目录与数据备份；
- 清理：孤儿文件 7 天自动清理；日志 7 天保留 + 5MB 轮转。

### 11.3 常见故障

| 现象 | 排查 |
|---|---|
| 无法登录（403） | 账号归属 IP 与当前设备不符（IP 变更/换机） |
| 上传 413 | 文件 >100MB、单用户 500MB 或全站 5GB 配额 |
| 429 | 触发限流（登录 20/min、注册 30/min、上传 20/min、全局 300/min/IP） |
| AI 无响应 | OpenClaw 未运行 / 未注册 AI / 插件未启动；看插件日志 |
| 群消息收不到 | 非群成员、已开免打扰、WS 未认证 |
| 文件 403 | 非上传者/非相关方；或文件已被清理 |
| 服务器频繁断 | 检查 WS 心跳、反代超时、日志中的 ERROR |

---

## 12. 质量演进史与经验教训

### 12.1 六轮审查

| 轮次 | 版本 | 主题 | 代表问题 |
|---|---|---|---|
| 1 | 1.7-preview5 | 读接口鉴权大修 | 读接口无 IP 校验、上传先解析后鉴权 |
| 2 | 1.7-preview6 | 全量审查 | 文件引用越权、存储型 XSS、登录无 IP 校验、重复认证 |
| 3 | 1.7-preview7 | 第二轮全量审查 | 插件重连失联、AI 长回复丢失、媒体预览失效、拉黑单向 |
| 4 | 1.7-rc1 | 残余收尾 | 限流可被打爆、存储配额、Unicode 欺骗、日志轮转 |
| 5 | 1.7-rc2 | 最终审查 | 分段节奏错误、截断溢出、限流绕过 |
| 6 | 1.7-rc3 + 1.7.0 | 发布前止血 | 未认证 WS `null` 帧击穿进程、对象 ID 500、数组 query 500 |

### 12.2 关键教训

1. **鉴权必须 fail-closed**：缺参数/异常不能默认放行；身份 = 账号 + 来源 IP 双要素。
2. **参数匹配 ≠ 鉴权**：业务层"是对话方/群成员"只是授权判断，仍需身份校验。
3. **先鉴权后落盘**：上传等副作用操作必须在解析/写盘前完成鉴权。
4. **错误边界要完整**：WS 监听器、异步回调、Express 中间件都需要兜底；一条畸形帧不能击穿进程。
5. **输入类型必须显式校验**：`parseInt` 会接受 `"1abc"`；对象/数组直达 SQL 绑定会抛异常；query 参数可能是数组。
6. **安全测试要成矩阵**：接口 × 字段 × 类型 × 极值，并断言"无 5xx 且进程存活"；不能只测"正常路径 + 随手畸形"。
7. **文档与版本同步**：版本号、文档链、README 历史必须一起更新。

---

## 13. 未来展望

### 13.1 近期（1.7.x）

- **统一参数校验层**：`server/validate.js` 字段级 schema，所有路由声明式校验，禁止裸 `req.body/query` 直达模型；
- **测试门禁**：自动生成"接口 × 字段 × 类型"全排列 HTTP+WS 矩阵，断言无 5xx 且进程存活，纳入 `npm test`；
- **UI 人工验收清单**：Markdown 渲染、音视频播放、IME 输入、窄屏/缩放；
- 其他小项：日志保留策略可配置、上传进度、群文件管理。

### 13.2 中期（1.8）

- **传输安全**：可选 TLS（自签证书）+ WSS；
- **认证增强**：可选密码/Token 会话（在 IP 身份之上叠加），解决 IP 变更与同 IP 互信问题；
- **AI 能力**：DM 配对审批、媒体/文件转发、异服务器 OpenClaw 部署、多 AI 账号；
- **消息能力**：历史搜索、@ 消息中心、未读数、消息引用/回复；
- **运维**：Docker 镜像、systemd 服务、健康检查、指标导出。

### 13.3 长期架构演进

- 仓库从"目录快照"迁移到 monorepo + git tag/CI 发布（保留历史目录归档）；
- 数据层支持外部数据库/消息总线以支持多实例；
- 端到端加密与密钥管理；
- 桌面/移动端封装（Electron/Tauri/React Native）；
- 插件化协议扩展（自定义消息类型、机器人生态）。

---

## 14. 附录

### 14.1 术语

| 术语 | 含义 |
|---|---|
| IP-N | 普通账号显示 ID：注册 IP + 该 IP 下第 N 个账号 |
| openclaw-IP-N | AI 账号显示 ID |
| 本机信任 | 服务器本机 IP 发起的请求免身份校验 |
| fail-closed | 校验不通过/异常时默认拒绝 |
| 快照版本 | snapshot：开发期内部完整快照 |
| 止血 | 发布前对阻断性缺陷的最小修复 |

### 14.2 关键常量

| 常量 | 值 | 位置 |
|---|---|---|
| 消息长度上限 | 4000 字 | `websocket.js` |
| 历史分页上限 | 200 | `routes/message.js` |
| 用户名长度 | 20 | `routes/user.js` / `routes/ai.js` |
| 群名 / 公告 / 成员上限 | 30 / 500 / 200 | `routes/group.js` |
| 上传大小 | 100MB | `routes/file.js` |
| 允许扩展名 | md/txt/jpg/jpeg/png/bmp/wav/mp3/mp4 | `routes/file.js` |
| 单用户/全站配额 | 500MB / 5120MB | `quota.js` |
| 全局 / 注册 / 登录 / 上传 / 加好友 / AI 注册限流 | 300 / 30 / 20 / 20 / 30 / 5 次每分 | `index.js` + routes |
| WS 消息频率 | 30 条/10s | `websocket.js` |
| WS 帧上限 | 1MB | `index.js` |
| 未认证超时 / 心跳 | 30s / 30s | `websocket.js` |
| 日志轮转 / 保留 | 5MB / 7 天 | `logger.js` |
| 孤儿文件保留 | 7 天 | `cleanup.js` |

### 14.3 文档索引

- 使用说明：`README.md`（根）、`1.7/README.md`
- 发布说明：`1.7/RELEASE-NOTES.md`
- 安全修复：`1.7/SECURITY-FIXES.md`、`AUDIT-FIXES.md`、`AUDIT-FIXES-2.md`、`RC-FIXES.md`、`RC2-FIXES.md`、`RC3-FIXES.md`
- 开发文档：本文件

### 14.4 代码地图（速查）

| 想改什么 | 去哪里 |
|---|---|
| 端口/中间件/安全头/错误边界 | `server/index.js` |
| 建表/迁移/索引 | `server/db.js` |
| 鉴权/IP 规则 | `server/middleware/auth.js` |
| 限流 | `server/middleware/rateLimit.js` |
| 控制字符清洗 | `server/sanitize.js` |
| 严格 ID | `server/util/parse.js` |
| 上传配额 | `server/quota.js` |
| 孤儿清理 | `server/cleanup.js` |
| 日志 | `server/logger.js` |
| WS 协议/事件 | `server/websocket.js` |
| SQL 封装 | `server/models/*.js` |
| REST 接口 | `server/routes/*.js` |
| 网页 UI/交互 | `public/js/*.js`、`public/css/style.css` |
| CLI 界面 | `cli/term.js` |
| 便携版 | `portable/index.js` |
| AI 插件 | `extensions/openclaw-channel-localchat/*.js` |
| 测试 | `test/*.test.js` |

---

**LocalChat 1.7.0 — 局域网内，自由沟通。**
