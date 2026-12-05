# LocalChat 2.0-alpha3 发布说明

> **版本**：`2.0.0-alpha.3`（目录 `2.0-alpha3`）
> **性质**：CLI TUI 模块化 + CLI 协议层重写 + 便携版从零重写
> **兼容**：命令、交互、协议、数据目录均不变

---

## 一、本版做了什么

### 1. CLI TUI 模块化（行为不变）

原 `cli/term.js`（2200+ 行单文件）通过 AST 安全拆分（每个方法原样迁移，无逻辑改动）：

| 模块 | 职责 | 行数 |
|---|---|---|
| `cli/term/index.js` | 构造函数 + mixin 组合 | 54 |
| `cli/term/base.js` | 终端原语、宽度/时间/输入/退出 | 165 |
| `cli/term/login.js` | 登录/注册/扫描/切换服务器 | 321 |
| `cli/term/main.js` | 主界面绘制、选择模式、输入模式、按键 | 492 |
| `cli/term/views.js` | 好友请求/AI/Workspace/建群/帮助视图 | 457 |
| `cli/term/commands.js` | 26 个斜杠命令与业务操作 | 526 |
| `cli/term/ws.js` | WS 事件处理与列表刷新 | 223 |
| `cli/term.js` | 兼容转发层 | 2 |

- 交互、快捷键、命令、界面完全不变；
- `Object.assign(TerminalUI.prototype, …)` 组合各模块，构造函数仍保留在入口。

### 2. CLI 协议客户端重写（`cli/client.js`）

- 统一 `api/get/post/put/del` + query 编码 + 15s 超时；
- **仅 GET 自动重试**（非幂等请求不重试）；
- 修复群删除请求丢失 `userId` query 的问题；
- WS 认证/重连/踢出/服务器切换逻辑整理；
- 方法名与签名保持兼容，`term` 模块无需改动调用方式。

### 3. 便携版从零重写（`portable/`）

- `client.js`：HTTP + WS 协议客户端（好友功能），统一超时与错误兜底；
- `index.js`：登录/注册/本机账号、好友列表、添加好友、请求、对话、撤回显示、断线补偿、控制字符清洗；
- 交互、命令、提示文案与 1.x 保持一致；
- 支持 `LOCALCHAT_PORTABLE_CONFIG` 指定配置文件（便于测试/多实例）；
- 类与纯函数导出，`require.main` 守卫，便于测试。

### 4. 新增测试

| 测试 | 覆盖 |
|---|---|
| `test/cli-contract.test.js` | term 模块引用的 client 方法齐全、TerminalUI 可实例化、26 命令、宽度/时间/端口、WS 处理器注册、Client URL/方法构建 |
| `test/portable.test.js` | 控制字符清洗；**真实服务器 + 管道输入**驱动：登录→好友列表→打开对话→发送→撤回显示→退出 |

---

## 二、验证

| 项目 | 结果 |
|---|---|
| `npm test` | **55/55 通过**（50 + CLI 契约 3 + 便携版 2） |
| `npm run lint` | **0 error / 0 warning** |
| 插件链路 | **13/13 通过** |
| CLI 冒烟 | `node cli/index.js --help`、TerminalUI 实例化、26 命令、WS 处理器注册 |
| 便携版 E2E | 登录 → `/list` → `/msg` → 发送 → `/back` → `/quit` 全流程通过 |
| 项目目录 | 无 `data/`、`logs/` 污染 |

---

## 三、兼容性

- CLI 快捷键、26 个命令、界面布局不变；
- 便携版菜单/命令/提示文案不变；
- HTTP/WS 协议、数据目录、网页客户端与 2.0-alpha2 一致；
- 环境变量新增 `LOCALCHAT_PORTABLE_CONFIG`（可选，默认 `~/.localchat-portable/config.json`）。

---

## 四、已知限制

- 交互式 TUI 无法自动化完整覆盖（已做结构契约与实例化测试），建议人工在终端过一遍：选择模式、命令模式、好友请求视图、AI 视图、建群、文件发送；
- OpenClaw 扩展仍沿用 1.7 实现（协议兼容）；
- 无 TLS、同 IP 多账号互信、本机免身份仍为设计边界。

---

## 五、下一步（2.0-alpha4）

1. 真实浏览器 + 终端人工验收清单（登录/聊天/文件/AI/窄屏/IME）；
2. 评估 OpenClaw 扩展模块化（connector/gateway/plugin 清理）；
3. 评估可选 TLS / Token 认证进入 beta。
