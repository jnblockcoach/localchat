# LocalChat 2.0-alpha2 发布说明

> **版本**：`2.0.0-alpha.2`（目录 `2.0-alpha2`）
> **性质**：网页客户端 JS 从零重写 + 测试门禁强化
> **兼容**：HTTP/WS 协议、数据目录、HTML/CSS、CLI/便携/扩展均不变

---

## 一、本版做了什么

### 1. 网页客户端 JS 分模块重写（HTML/CSS 不变）

| 文件 | 职责 | 行数（约） |
|---|---|---|
| `public/js/api.js` | REST 封装：统一 request/query 编码/错误兜底 | 110 |
| `public/js/cache.js` | 账号隔离缓存、去重、撤回更新、登出清理、版本迁移 | 90 |
| `public/js/ws.js` | 连接/认证/重连/事件分发（含登出重连竞态修复） | 97 |
| `public/js/ui.js` | 渲染：侧栏/消息/文件/Markdown/弹窗/状态 | 483 |
| `public/js/app.js` | 状态与业务：登录/好友/群聊/文件/AI/@提及/WS 事件 | 1055 |

- 保留原有全局对象 `API / CACHE / WS / UI / APP / currentUser` 与全部 DOM ID/class；
- 所有用户数据继续走属性安全转义；Markdown 链接经 URL 解析 + 协议白名单；
- 修复 1.x 客户端遗留的重复缓存、登出后重连等小问题；
- **未改动 `public/index.html` 与 `public/css/style.css`**，界面样式完全一致。

### 2. 全接口 × 字段 × 类型矩阵门禁（`test/matrix.test.js`）

- 写接口：对每个字段依次注入对象/数组/布尔/浮点/垃圾字符串/负数/超长/空值，断言一律 4xx、进程存活；
- 读接口：路径/query 的非法 ID、数组 query、负数分页、路径穿越等；
- WS：每种消息的字段类型矩阵、非对象帧（null/数字/字符串/数组）、超大帧、未知 type；
- 轮换来源 IP 避免限流掩盖校验结果；结束时断言服务器日志无 ERROR。
- **该矩阵纳入 `npm test`，作为后续版本的发布门禁。**

### 3. 前端质量测试

- `test/web-contract.test.js`：静态检查 JS 引用的所有 DOM ID、`APP/UI` 方法、`API` 方法、`data-close` 目标均存在；
- `test/web-logic.test.js`：用最小 DOM/存储桩在 Node 中加载前端脚本，验证转义、Markdown 白名单、消息渲染、缓存隔离、API query 编码与错误兜底。

### 4. 工程清理

- 2.0 服务端与测试 lint 全绿（0 error / 0 warning）；
- 保留 1.7 的 CLI/便携/扩展实现（协议兼容）。

---

## 二、验证

| 项目 | 结果 |
|---|---|
| `npm test` | **50/50 通过** |
| 校验/矩阵 | 写接口 21 组 × 字段 × 类型、读接口 22 组、WS 12 组 + 非对象/超大帧 |
| 前端契约 | 6 项（脚本顺序/ID/方法/API/data-close） |
| 前端逻辑 | 6 项（转义/Markdown/渲染/缓存/API/方法齐全） |
| 插件链路 | **13/13 通过** |
| `npm run lint` | **0 error / 0 warning** |

---

## 三、兼容与升级

- **协议/数据**：与 2.0-alpha1、1.7.0 一致；`data/chat.db` 直接复用；
- **界面**：`index.html`、`style.css` 未改，交互与样式不变；
- **客户端**：CLI / 便携版 / OpenClaw 扩展未改，继续使用。

从 alpha1 升级：替换目录 → `npm install` → `npm start`。

---

## 四、已知限制（alpha 阶段）

- 浏览器渲染类交互（音视频播放、Markdown 视觉、IME）建议人工过一遍；
- CLI / 便携版尚未重写（计划 alpha3）；
- 无 TLS、同 IP 多账号互信、本机免身份仍为设计边界；
- 测试依赖 Linux `127.0.0.x` 回环别名。

---

## 五、下一步（2.0-alpha3）

1. CLI / 便携版分模块重写（交互与命令不变）；
2. 真实浏览器人工验收清单（登录/聊天/文件/AI/移动端窄屏）；
3. 评估可选 TLS / Token 认证进入 beta。
