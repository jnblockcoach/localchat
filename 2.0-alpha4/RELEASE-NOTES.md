# LocalChat 2.0-alpha4 发布说明

> **版本**：`2.0.0-alpha.4`（目录 `2.0-alpha4`）
> **性质**：OpenClaw 扩展模块化重写 + 人工验收清单
> **兼容**：插件入口/配置/协议不变；LocalChat 服务端与客户端不变

---

## 一、本版做了什么

### 1. OpenClaw 扩展模块化（行为保持）

| 模块 | 职责 |
|---|---|
| `config.js` | 常量、`resolveAccount`、`configAdapter`、Gateway 端口/token、IPv6 WS URL |
| `api.js` | LocalChat HTTP 查询（5s 超时）、互联目标读取 |
| `message-utils.js` | 会话 key 构建（纯函数） |
| `inbound.js` | AI 回复链路：`chat.send` → 分段 → 发回 LocalChat |
| `gateway-manager.js` | Gateway 生命周期：本机/互联选择、失败回退、30s 轮询切换 |
| `connector.js` | 重写：AI 账号发现、WS 收发、@ 过滤、退避重连 |
| `plugin.js` | 瘦身为连接编排（start/stop/共享单例） |
| `gateway-client.js` / `reply-utils.js` / `index.js` | 保持（Gateway RPC / 分段工具 / 入口） |

### 2. 修复：AI 在插件启动后才注册时消息链路未接通

原实现中，插件启动时若 AI 账号尚未注册，会启动 30s 轮询；轮询成功后只建立连接，**没有注册 inbound 消息处理**，导致 AI 能上线但不会回复。本版在轮询成功后统一调用 `attachInbound()`，补齐该链路。

### 3. 其他改进

- Gateway URL 支持 IPv6（`ws://[::1]:18789`）；
- 互联轮询在 LocalChat 暂时不可达时保持当前 Gateway，不再误切回本机；
- 定时器 `unref`，不阻止进程退出；
- 新增纯逻辑测试 `test/extension-utils.test.js`（配置/URL/会话 key/回复分段/互联读取）。

### 4. 人工验收清单

新增 `ACCEPTANCE.md`：网页版、完整 CLI、便携版、AI/OpenClaw、安全抽检、运维六大类逐项清单与验收签字表，覆盖自动化无法验证的渲染、IME、音视频、窄屏、多端等场景。

---

## 二、验证

| 项目 | 结果 |
|---|---|
| `npm test` | **60/60 通过**（55 + 扩展纯逻辑 5） |
| `npm run lint` | **0 error / 0 warning** |
| 插件链路 `test/test-connector.js` | **13/13 通过**（AI 注册→好友→私聊→群聊 @→回复→停止） |
| 版本一致性 | 4 包 + lock + clientVersion 全部 `2.0.0-alpha.4` |

---

## 三、兼容性

- OpenClaw 插件入口 `index.js`、配置项（serverUrl/botUserId/botUsername/mentionOnly）不变；
- 插件文件布局新增模块，但 `connector.js` / `plugin.js` 导出与行为保持；
- LocalChat 服务端/网页/CLI/便携版与 2.0-alpha3 一致。

---

## 四、已知限制

- 人工验收清单尚未执行（需真实浏览器/终端/多设备）；
- 扩展依赖 OpenClaw 内部 GatewayClient 模块（版本升级可能需适配）；
- DM 策略仍为 allow-all（计划 beta 收紧）；
- 无 TLS、同 IP 多账号互信、本机免身份仍为设计边界。

---

## 五、下一步

1. 执行 `ACCEPTANCE.md` 全量人工验收，记录问题；
2. 评估 TLS / Token 认证进入 2.0-beta；
3. 扩展 DM 配对审批与媒体消息转发。
