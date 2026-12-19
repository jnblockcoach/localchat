# LocalChat 2.0-beta3 — 局域网即时通讯系统

> **版本 2.0-beta3（可选 TLS/WSS / npm: 2.0.0-beta.3）**
> beta3 以**精简与重构**为主：CLI/便携版共享协议客户端与配置存储、网页 APP 拆分、服务端探测/消息附件逻辑去重；功能与 beta2 保持一致。
> 人工验收清单见 `ACCEPTANCE.md`。

---

## ✨ 核心特性

- **账号体系（IP-序号）**：`IP-N` 显示；同设备多账号；AI 账号 `openclaw-IP-N`；IPv6 双栈监听与地址规范化
- **网页版**：注册/登录、好友、私聊/群聊、撤回、@提及、多行消息、文件预览（图片/音视频/md/txt）、在线状态、断线重连
- **完整 CLI**：键盘导航选择模式 + 27 个斜杠命令、局域网扫描、好友请求快速处理、退群
- **便携版**：行式交互，仅好友对话；支持实时撤回提示
- **AI 助理**：OpenClaw Channel 插件、私聊/群聊 @ 回复、长回复分段、机器互联（可选 token）、Gateway 断线重连/回退
- **安全与可靠性**：IP 身份校验、Origin/Host 校验、限流、配额、文件访问控制、XSS/终端注入防护、日志轮转、孤儿清理
- **可选 TLS**：提供证书/私钥即启用 HTTPS/WSS，并自动发送 HSTS；证书/私钥必须成对提供

## 🚀 快速开始

```bash
# 在 2.0-beta3 目录
npm install        # 首次
npm start          # 服务器（默认 3000）
```

| 客户端 | 使用方式 |
|---|---|
| 网页版 | 浏览器打开 `http://<服务器IP>:3000` |
| 完整 CLI | `npm run localchat`（或 `--server IP:端口`） |
| 便携版 | `npm run portable` |
| CLI 安装指引 | `http://<服务器IP>:3000/cli` |

局域网其他电脑：Node.js 22.5+（推荐 24 LTS）+ 复制本目录，运行 `npm run localchat -- --server <服务器IP>:3000`。

常用环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `PORT` | `3000` | 服务器端口 |
| `LOCALCHAT_HOST` | 未设置 | 未设置时双栈监听所有接口；可指定绑定地址 |
| `LOCALCHAT_DATA_DIR` | `<项目>/data` | 数据/日志目录 |
| `LOCALCHAT_ALLOWED_ORIGINS` | 空 | 额外允许的浏览器 Origin（逗号分隔） |
| `LOCALCHAT_TLS_CERT` / `LOCALCHAT_TLS_KEY` | 未设置 | 必须同时提供才启用 HTTPS/WSS |

## 🧱 2.0 架构要点

```
HTTP 请求 → 安全头 → 全局限流 → 来源校验 → JSON 解析
          → 路由级限流 → validate(schema) → requireIdentity → 业务 → 统一错误中间件

WS 帧 → 来源校验 → JSON 解析 → 必须为普通对象 → schema 校验 → 限流 → handler → 错误边界
```

- **统一校验层**（`server/validate.js`）：所有 HTTP body/query/params 与 WS 消息均通过声明式 schema 校验；业务代码只使用校验后的 `req.data` / payload。
- **网页客户端模块化**：`api` / `cache` / `ws` / `ui` / `groups` / `chat` / `ai` / `events` / `app`，HTML/CSS 不变。
- **CLI/便携共享**：`shared/client`（HTTP/WS）、`shared/config-store`、`shared/server-address`、`shared/terminal`；CLI 仍保留 `term/*` 模块。
- **错误边界**（`server/errors.js`）：`AppError` + Express 统一错误中间件 + WS 监听器整体 try/catch + 进程级兜底；5xx 只返回通用文案，细节仅进日志。
- **身份模型**：`账号 + 来源 IP` 双要素，fail-closed；本机信任、同 IP 多账号互信（与 1.7 一致）。
- **目录收敛**：未登录搜索仅返回来源 IP 账号；`/me`、`/online` 需要身份；`/api/health` 供扫描/就绪探测。

## 🔐 为什么有 2.0

1.x 的多次修复证明：**靠逐接口补校验必然遗漏**（对象/数组 ID、数组 query、WS `null` 帧等）。2.0 把校验与错误处理提升为架构级约束：

- 参数不合法 → 统一 400，不再直达 SQL 绑定；
- 任何 WS 帧异常 → 仅返回错误，不击穿进程；
- 任何未预期异常 → 统一 500 通用文案 + 日志，不泄露内部信息；
- 端口占用、DB/TLS 初始化失败 → 进程非 0 退出，不再“假活”。

## ✅ 测试

```bash
npm test        # 72 项：服务端/矩阵/前端契约与逻辑/CLI 契约/便携版 E2E/扩展逻辑/TLS/启动/IPv6/迁移
npm run lint    # 0 error（含 server/shared/public/cli/portable/extension）
```

集成测试启动真实服务器 + 临时数据目录，覆盖：账号/好友/群聊/消息/文件/AI 边界、**全接口 × 字段 × 类型自动矩阵**、WS 非对象 payload 与超大帧、进程存活断言、撤回脱敏、Origin 校验、IPv6 双栈、端口冲突、老库迁移；前端另有 DOM 契约与纯逻辑测试。

插件链路（需 OpenClaw 或已注册 AI）：

```bash
cd extensions/openclaw-channel-localchat
node test/test-connector.js http://127.0.0.1:3000   # 13 项
```

## 📦 兼容性

- **协议兼容**：HTTP 路径/参数/响应、WS 事件名与 1.7 基本一致；`/me`、`/online`、`/search` 增加了身份参数约束。
- **数据兼容**：沿用 1.7 的 `data/chat.db` 结构，启动自动迁移（建议先备份 `data/`）。
- **配置兼容**：`PORT`、`LOCALCHAT_DATA_DIR`、配额/日志环境变量与 1.7 相同；新增 `LOCALCHAT_HOST`、`LOCALCHAT_ALLOWED_ORIGINS`。

## 🗺️ 路线图

| 阶段 | 内容 |
|---|---|
| 2.0-alpha1 | 服务端从零重写：统一校验层、错误边界、模块化 |
| 2.0-alpha2 | 网页客户端 JS 分模块重写 + 全接口矩阵 + 前端契约/逻辑测试 |
| 2.0-alpha3 | CLI TUI 模块化 + CLI 协议层重写 + 便携版从零重写 |
| 2.0-alpha4 | OpenClaw 扩展模块化 + 人工验收清单 |
| 2.0-beta1 | 可选 TLS/WSS（HTTPS+HSTS+CLI/便携支持）；64 项测试 |
| 2.0-beta2 | 安全/边界收口：撤回、Origin、IPv6、启动失败、群聊、AI 互联；72 项测试 |
| **2.0-beta3（本版）** | 代码精简/重构：共享客户端与配置、网页 APP 拆分、服务端逻辑去重；行为保持 beta2 |
| 2.0-beta4 | 执行人工验收；评估 Token/密码认证、DM 配对、媒体转发 |
| 2.0 | 正式版：稳定性验收、文档与迁移工具 |

## 📚 文档

- 开发文档：`DEVELOPMENT.md`（架构、校验层、开发流程、测试体系）
- 发布说明：`RELEASE-NOTES.md`
- 1.7 历史修复：`../1.7/RELEASE-NOTES.md`、`../1.7/AUDIT-FIXES*.md`、`../1.7/RC*-FIXES.md`

---

**LocalChat 2.0-beta3** — 局域网内，自由沟通。
