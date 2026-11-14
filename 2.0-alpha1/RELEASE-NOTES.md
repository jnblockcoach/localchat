# LocalChat 2.0-alpha1 发布说明

> **版本**：`2.0.0-alpha.1`（目录 `2.0-alpha1`）
> **性质**：2.0 架构重写首个预览版
> **兼容**：HTTP/WS 协议与 1.7 一致；数据目录结构一致；现有客户端无需修改

---

## 一、本版做了什么

### 1. 服务端从零重写（核心）

| 模块 | 职责 |
|---|---|
| `server/config.js` | 常量/环境变量集中管理 |
| `server/validate.js` | **统一参数校验层**（声明式 schema，HTTP + WS 共用） |
| `server/errors.js` | `AppError`、async 包装、Express 错误中间件、进程级兜底 |
| `server/auth.js` + `auth-utils.js` | 账号 + 来源 IP 双要素鉴权（fail-closed） |
| `server/rate-limit.js` | 固定窗口限流（按 IP / 路由，桶上限 + 摊销清理） |
| `server/sanitize.js` | 控制字符 / 不可见字符清洗 |
| `server/quota.js` / `cleanup.js` | 上传配额 / 孤儿文件清理 |
| `server/db.js` | SQLite 表结构、索引、老库迁移 |
| `server/models/*` | 7 个模型，全部 SQL 参数化 |
| `server/routes/*` | 8 组 REST 路由，**每个参数都有 schema** |
| `server/ws.js` | WS 网关：帧校验、限流、认证、事件、心跳、错误边界 |
| `server/app.js` / `index.js` | 应用装配 / 启动 |

### 2. 根治"止血止不住"

- **参数不再直达模型**：所有 body/query/params 先经 `validate(schema)`，ID 必须是严格正整数，字符串有类型/长度/多行清洗规则；
- **对象/数组 ID、数组 query、畸形 JSON** 统一 400；
- **WS 帧必须为普通对象**：`null`/数字/字符串/数组/超大帧只返回错误或断开，不会击穿进程；
- **统一错误边界**：任何未预期异常 → 日志 + 通用 500；WS 监听器整体 try/catch；进程级 `uncaughtException`/`unhandledRejection` 兜底；
- **信息收敛**：500 响应不再返回 SQLite 内部错误文本。

### 3. 客户端策略

为满足"功能、结构、样式完全不变"并保证稳定性，本版**沿用 1.7 的网页/CLI/便携/扩展实现**（协议兼容）；网页 JS 的分模块重写安排在 2.0-alpha2。

---

## 二、验证

| 项目 | 结果 |
|---|---|
| `npm test` | **34/34 通过** |
| 校验层单测 | 7 项（类型/极值/对象数组/非对象输入/WS schema） |
| 集成测试 | 10 项（账号/好友/私聊/群聊/消息/文件/校验矩阵/WS 安全/AI 边界/错误边界） |
| 插件链路 | **13/13 通过**（真实服务器 + AI 注册/私聊/群聊 @/回复） |
| 冒烟 | 20/20（注册→登录→好友→私聊→群聊→文件→校验探针→WS null） |
| `npm run lint` | **0 error**（服务端/测试；沿用客户端仅有存量风格 warning） |

**校验矩阵覆盖**：19 个写接口的对象/数组/错误类型、畸形 JSON、数组 query、非法路径 ID、不存在目标、WS 非对象 payload、2MB 帧——全部 4xx 或安全关闭，服务器存活、0 ERROR 日志。

---

## 三、兼容与升级

- **协议**：HTTP 路径/参数/响应、WS 上行/下行事件与 1.7 完全一致；
- **数据**：沿用 `data/chat.db`（WAL）与 `data/files/`；启动自动迁移老库（建议升级前备份）；
- **配置**：`PORT`、`LOCALCHAT_DATA_DIR`、`LOCALCHAT_USER_QUOTA_MB`、`LOCALCHAT_TOTAL_QUOTA_MB`、`LOCALCHAT_LOG_*` 均沿用。

从 1.7 升级：停止服务 → 备份 `data/` → 使用 `2.0-alpha1` 目录指向同一 `data/`（或复制）→ `npm install && npm start`。

---

## 四、已知限制（alpha 阶段）

- 客户端未重写（按计划在 alpha2）；
- 未新增功能：本版目标是架构与可靠性，功能与 1.7.0 对齐；
- 无 TLS、同 IP 多账号互信、本机免身份仍是设计边界；
- 测试依赖 Linux `127.0.0.x` 回环别名；
- 浏览器渲染类交互建议人工验收（Markdown/音视频/IME）。

---

## 五、下一步（2.0-alpha2）

1. 网页客户端 JS 分模块重写（HTML/CSS 与交互不变）；
2. 全接口 × 字段 × 类型自动矩阵纳入 `npm test` 作为发布门禁；
3. 清理 1.x 遗留的客户端防御性代码；
4. 评估 CLI/便携版重写。
