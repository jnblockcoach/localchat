# LocalChat 2.0-alpha1 — 局域网即时通讯系统

> **版本 2.0-alpha2（网页客户端重写 + 测试门禁 / npm: 2.0.0-alpha.2）**
> 服务端：**统一参数校验层 + 完整错误边界**（alpha1 完成）。
> 网页客户端 JS：**分模块从零重写**（HTML/CSS 与交互样式完全不变）。
> CLI / 便携版 / OpenClaw 扩展沿用 1.7 协议兼容实现。

---

## ✨ 核心特性（与 1.7 一致）

- **账号体系（IP-序号）**：`IP-N` 显示；同设备多账号；AI 账号 `openclaw-IP-N`；IPv6 规范化
- **网页版**：注册/登录、好友、私聊/群聊、撤回、@提及、多行消息、文件预览（图片/音视频/md/txt）、在线状态、断线重连
- **完整 CLI**：键盘导航选择模式 + 26 个斜杠命令、局域网扫描、好友请求快速处理
- **便携版**：行式交互，仅好友对话
- **AI 助理**：OpenClaw Channel 插件、私聊/群聊 @ 回复、长回复分段、机器互联（token）
- **安全与可靠性**：IP 身份校验、限流、配额、文件访问控制、XSS/终端注入防护、日志轮转、孤儿清理

## 🚀 快速开始

```bash
cd 2.0-alpha1
npm install        # 首次
npm start          # 服务器（默认 3000）
```

| 客户端 | 使用方式 |
|---|---|
| 网页版 | 浏览器打开 `http://<服务器IP>:3000` |
| 完整 CLI | `npm run localchat`（或 `--server IP:端口`） |
| 便携版 | `npm run portable` |
| CLI 安装指引 | `http://<服务器IP>:3000/cli` |

局域网其他电脑：Node.js 22+ + 复制本目录，运行 `npm run localchat -- --server <服务器IP>:3000`。

## 🧱 2.0 架构要点

```
HTTP 请求 → 安全头 → 全局限流 → JSON 解析
          → 路由级限流 → validate(schema) → requireIdentity → 业务 → 统一错误中间件

WS 帧 → JSON 解析 → 必须为普通对象 → schema 校验 → 限流 → handler → 错误边界
```

- **统一校验层**（`server/validate.js`）：所有 HTTP body/query/params 与 WS 消息均通过声明式 schema 校验；业务代码只使用校验后的 `req.data` / payload，**禁止裸 `req.body/query` 直达模型**。
- **网页客户端模块化**：`api`（REST）/ `cache`（账号隔离缓存）/ `ws`（重连与事件）/ `ui`（渲染）/ `app`（状态与业务），HTML/CSS 不变。
- **错误边界**（`server/errors.js`）：`AppError` + Express 统一错误中间件 + WS 监听器整体 try/catch + 进程级兜底；5xx 只返回通用文案，细节仅进日志。
- **身份模型**：`账号 + 来源 IP` 双要素，fail-closed；本机信任、同 IP 多账号互信（与 1.7 一致）。
- **模块化**：config / logger / db / validate / errors / auth / rate-limit / sanitize / quota / cleanup / models / routes / ws，各司其职。

## 🔐 为什么有 2.0

1.x 的多次修复证明：**靠逐接口补校验必然遗漏**（对象/数组 ID、数组 query、WS `null` 帧等）。2.0 把校验与错误处理提升为架构级约束：

- 参数不合法 → 统一 400，不再直达 SQL 绑定；
- 任何 WS 帧异常 → 仅返回错误，不击穿进程；
- 任何未预期异常 → 统一 500 通用文案 + 日志，不泄露内部信息。

## ✅ 测试

```bash
npm test        # 50 项：校验层/限流/鉴权/配额/清理/日志/集成/WS/插件重连/全接口矩阵/前端契约与逻辑
npm run lint    # 0 error
```

集成测试启动真实服务器 + 临时数据目录，覆盖：账号/好友/群聊/消息/文件/AI 边界、**全接口 × 字段 × 类型自动矩阵**、WS 非对象 payload 与超大帧、进程存活断言；前端另有 DOM 契约与纯逻辑测试。

插件链路（需 OpenClaw 或已注册 AI）：

```bash
cd extensions/openclaw-channel-localchat
node test/test-connector.js http://127.0.0.1:3000   # 13 项
```

## 📦 兼容性

- **协议兼容**：HTTP 路径/参数/响应、WS 事件名与 1.7 一致；现有网页/CLI/便携/扩展可直接使用。
- **数据兼容**：沿用 1.7 的 `data/chat.db` 结构，启动自动迁移（建议先备份 `data/`）。
- **配置兼容**：`PORT`、`LOCALCHAT_DATA_DIR`、配额/日志环境变量与 1.7 相同。

## 🗺️ 路线图

| 阶段 | 内容 |
|---|---|
| 2.0-alpha1 | 服务端从零重写：统一校验层、错误边界、模块化 |
| **2.0-alpha2（本版）** | 网页客户端 JS 分模块重写（HTML/CSS 不变）；全接口 × 字段 × 类型矩阵 + 前端契约/逻辑测试纳入门禁 |
| 2.0-alpha3 | CLI / 便携版分模块重写（交互不变）；真实浏览器人工验收清单 |
| 2.0-beta | 可选 TLS、Token/密码认证、DM 配对、媒体转发 |
| 2.0 | 正式版：稳定性验收、文档与迁移工具 |

## 📚 文档

- 开发文档：`DEVELOPMENT.md`（架构、校验层、开发流程、测试体系）
- 发布说明：`RELEASE-NOTES.md`
- 1.7 历史修复：`../1.7/RELEASE-NOTES.md`、`../1.7/AUDIT-FIXES*.md`、`../1.7/RC*-FIXES.md`

---

**LocalChat 2.0-alpha2** — 局域网内，自由沟通。
