# LocalChat 2.0-beta3 发布说明

> **版本**：`2.0.0-beta.3`（目录 `2.0-beta3`）
> **性质**：代码精简/重构版，行为与 2.0-beta2 保持一致
> **基线**：2.0-beta2

---

## 一、本版做了什么

### 1. CLI/便携版共享协议层

- 新增 `shared/client.js`：CLI 与便携版共用 HTTP 请求、超时、GET 重试、WS 认证/重连/kicked 处理；
- `cli/client.js`、`portable/client.js` 改为兼容入口，删除约 150 行重复实现；
- 新增 `shared/config-store.js`：统一 JSON 配置读写；
- 新增 `shared/server-address.js`：统一 `--server`、IPv4/IPv6、URL 解析；
- 新增 `shared/terminal.js`：统一 C0/C1 控制字符清洗。

### 2. 网页 APP 拆分

`public/js/app.js` 从约 1100 行降至约 390 行，按职责拆为：

- `app.js`：登录、列表、好友、生命周期；
- `groups.js`：群聊创建/成员/公告/转让/退群；
- `chat.js`：消息、文件、撤回、@ 提及；
- `ai.js`：AI 注册、Workspace、机器互联；
- `events.js`：DOM 事件绑定与 WebSocket 事件分发。

各模块通过 `Object.assign(APP, ...)` 挂载，HTML/事件绑定方式不变。

### 3. 服务端去重

- 新增 `server/openclaw.js`：统一本机/远端 Gateway 探测与 5 秒缓存；
- `server/routes/ai.js` 只保留业务路由；
- `server/models/messages.js` 合并附件查询逻辑，撤回脱敏只保留一处。

### 4. CLI 命令简化

- 单 ID 命令（`/msg`、`/add`、`/accept`、`/block`、`/leave` 等）改为表驱动分发；
- 新增 `_parseIdArg`、`_openConversation`、`_doRecall` 小助手；
- 命令数量仍为 27，行为不变。

### 5. 清理死代码

- 移除网页未使用的 `API.getUser`、`API.getSentRequests`、`UI.getEl`、`CACHE.clear`；
- 移除未使用的 `_aiStatus` 网页状态；
- 保留 CLI/便携版测试所需的兼容导出。

### 6. 版本与文档

- 4 个 package、2 个 lock、扩展 `clientVersion` 统一为 `2.0.0-beta.3`；
- README/DEVELOPMENT/ACCEPTANCE 更新；
- 测试仍为 **72 项**，全部通过。

---

## 二、验证

| 项目 | 结果 |
|---|---|
| `npm test` | **72/72 通过** |
| `npm run lint` | **0 error** |
| CLI/便携 E2E | 通过 |
| 启动冲突/IPv6/迁移/TLS/Origin/撤回 | 通过 |

---

## 三、兼容性

- 功能、HTTP/WS 协议、数据目录与 beta2 一致；
- CLI/便携版仍从 `cli/`、`portable/` 启动，内部改为引用 `shared/`；
- 复制整个版本目录即可运行；单独复制 `cli/` 或 `portable/` 子目录不再自包含。

---

## 四、已知限制

- 仍为 IP 身份模型，未引入 Token/密码认证；
- Origin 校验只防浏览器跨站，不防御同机恶意进程；
- DM 配对审批仍为 allow-all；
- 人工验收清单尚待真实设备执行。

---

## 五、下一步（2.0-beta4 / 正式版）

1. 执行 `ACCEPTANCE.md` 全量人工验收（HTTP + TLS + IPv6）；
2. 评估 Token/密码认证，解决 IP 变更与同 IP 互信；
3. DM 配对审批、媒体消息转发；
4. 稳定性观察后发布 2.0 正式版。
