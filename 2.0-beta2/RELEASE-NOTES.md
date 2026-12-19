# LocalChat 2.0-beta2 发布说明

> **版本**：`2.0.0-beta.2`（目录 `2.0-beta2`）
> **性质**：beta2 —— 安全与边界收口版
> **基线**：2.0-beta1（全栈模块化 + 可选 TLS）

---

## 一、本版做了什么

### 1. 撤回语义修正

- 撤回后的历史消息不再返回原文：`content=''`、`file_id/file=null`；
- `msg_recalled` 事件只包含脱敏后的消息；
- 文件访问控制只认可 `status='sent'` 的消息引用，接收方在撤回后不能再下载文件；
- 上传者仍可访问自己上传的文件，若同一文件另有未撤回引用则相关方仍可访问。

### 2. 浏览器来源校验

- WebSocket 握手校验 `Origin`；跨站网页返回 `1008 origin not allowed`；
- HTTP 写请求（JSON/multipart/删除等）校验 `Origin`，跨站返回 403；
- 无 `Origin` 的 CLI/便携版/OpenClaw 插件保持兼容；
- 支持 `LOCALCHAT_ALLOWED_ORIGINS` 额外白名单。

### 3. 目录与鉴权收敛

- 新增免鉴权 `/api/health`，只返回 `{ok:true}`；
- `/api/users/me`、`/api/users/online` 增加身份校验；
- 未登录的 `/api/users/search` 只返回来源 IP 的账号；登录后携带 `userId` 才全局搜索；
- `/api/users/online` 只返回最小字段（不再返回完整 DB 行）；
- 局域网扫描与测试就绪探测改用 `/api/health`。

### 4. IPv6 与启动可靠性

- 默认不指定 HOST 时双栈监听，支持 `[::1]` 访问；新增 `LOCALCHAT_HOST`；
- `normalizeIp` 统一 IPv6 文本形式（大小写、压缩、方括号、scope id）；
- CLI/便携版修正裸 IPv6、`[IPv6]:port` 参数解析；
- 端口占用、DB 初始化失败、TLS 配置不完整/证书加载失败时非 0 退出；
- WS 服务器转发底层 `error` 增加监听，避免 `EADDRINUSE` 被二次抛出后进程挂起。

### 5. 校验与错误边界

- `int` 类型严格拒绝对象/数组/布尔/浮点/科学计数/超出安全整数；
- 历史分页 `offset` 增加上限，超大值不再触发 SQLite 绑定 500；
- 非法文件扩展名返回 400（此前为 500）；
- `/api/*` 未知路由统一返回 `{error, code:'NOT_FOUND'}` JSON；
- 新增 API Origin 校验中间件。

### 6. 群聊控制

- 创建群/添加成员只能邀请好友；
- 创建群时初始成员收到 `group_added` 实时通知；
- 添加/移除/转让/公告发送 `group_updated` 给相关成员；
- 新增普通成员退群接口 `POST /api/groups/leave`，群主需先转让或解散；
- 创建群成员上限修正为 `LIMITS.members - 1`（加创建者不超过 200）；
- CLI 新增 `/leave <GID>`（共 27 个命令）；网页群聊头部增加退出按钮。

### 7. AI 互联链路

- 目标 IP 的普通用户即使不是 AI 好友，也能看到发给本机的互联请求；token 对远端始终隐藏；
- 网页/CLI 发起互联支持可选目标 Gateway Token；
- 网页好友请求弹窗支持同意/拒绝/断开互联；
- Gateway 切换改为“新连接成功后再停旧连接”，失败回退本机并保留现有连接；
- Gateway 断线后由轮询检测 `ready` 并重连；
- AI connector 收到 `kicked` 后停止自动重连，避免与登录端互踢；AI 账号缺失时 10 秒重试；
- 群聊 @ 过滤使用服务器实际 AI 昵称。

### 8. 客户端健壮性

- 网页在线状态快照改为整体替换，修复重连后离线好友仍显示在线；
- 网页发送失败保留输入；文件上传前检查 WS 连接；
- 网页 API 增加 15 秒请求超时、上传 120 秒超时；
- 退出登录不再显示“正在重连”横幅；
- 便携版支持实时 `msg_recalled` 提示；
- C1 控制字符（U+0080–U+009F）纳入服务端/CLI/便携版清洗。

### 9. 工程与文档

- 版本统一为 `2.0.0-beta.2`（4 个 package + 2 个 lock + 扩展 clientVersion）；
- `npm run lint` 扩展至 `cli/ portable/ extensions/`，新增扩展 ESLint 配置；
- 新增 `engines.node >=22.5.0`；
- 新增启动冲突、IPv6、老库迁移测试；
- README/DEVELOPMENT/ACCEPTANCE 更新到 beta2。

---

## 二、验证

| 项目 | 结果 |
|---|---|
| `npm test` | **72/72 通过** |
| 启动冲突 | 第二实例非 0 退出，不挂起 |
| IPv6 | 默认双栈，`[::1]/api/health` 200 |
| 老库迁移 | 移除 `users.ip UNIQUE`，同 IP 可注册第二账号 |
| Origin | 恶意 HTTP 403；恶意 WS 1008 |
| 撤回 | 原文/文件不再可读 |
| `npm run lint` | **0 error** |

---

## 三、兼容性

- 默认 HTTP/WS 行为保持；新增来源校验，浏览器跨站请求会被拒绝；
- `/api/users/me`、`/api/users/online` 需要身份参数；CLI/网页已同步；
- 未登录昵称搜索仅返回本机 IP 账号；
- 数据目录结构不变，启动自动迁移 1.7 老库；
- CLI 命令从 26 增至 27（新增 `/leave`）。

---

## 四、已知限制

- 仍为 IP 身份模型，未引入 Token/密码认证；同 IP 多账号互信；
- Origin 校验不能防御同一台机器上的恶意进程，也不能完全替代认证；
- DM 配对审批仍为 allow-all；
- TLS 为可选自带证书，未内置证书管理；
- 人工验收清单尚待真实设备执行。

---

## 五、下一步（2.0-beta3 / 正式版）

1. 执行 `ACCEPTANCE.md` 全量人工验收（HTTP + TLS + IPv6）；
2. 评估 Token/密码认证，解决 IP 变更与同 IP 互信；
3. DM 配对审批、媒体消息转发；
4. 稳定性观察后发布 2.0 正式版。
