# LocalChat 2.0-beta1 发布说明

> **版本**：`2.0.0-beta.1`（目录 `2.0-beta1`）
> **性质**：首个 Beta —— 可选 TLS/WSS + 客户端支持 + 验收清单补充
> **兼容**：不启用 TLS 时行为与 2.0-alpha4 完全一致

---

## 一、本版做了什么

### 1. 可选 HTTPS / WSS（服务端）

同时提供证书与私钥即启用 TLS，否则保持 HTTP/WS：

```bash
LOCALCHAT_TLS_CERT=./cert.pem LOCALCHAT_TLS_KEY=./key.pem npm start
```

- `server/index.js` 根据环境变量选择 `http` / `https`；
- WebSocket 自动随 HTTPS 升级为 `wss://`（同一端口）；
- 启用 TLS 时自动发送 `Strict-Transport-Security: max-age=31536000`；
- 证书加载失败时明确报错退出，不静默降级；
- 启动日志明确标注 `HTTPS` / `HTTP`。

### 2. 客户端 TLS 支持

| 客户端 | 支持方式 |
|---|---|
| 网页版 | 自动跟随页面协议（`https:` → `wss:`），无需配置 |
| 完整 CLI | `--server https://host:port` 或 `--server host --tls`；配置持久化 `tls` |
| 便携版 | 同上（`--server https://host:port` / `--tls`） |
| OpenClaw 扩展 | `serverUrl` 使用 `https://` 时自动 `wss://`；Gateway 支持 IPv6 |

- IPv6 主机在 URL 中自动加方括号（`https://[::1]:3443`）；
- CLI 修改服务器地址支持输入完整 URL（含 https）；
- 扫描功能仍探测 HTTP 服务器；HTTPS 服务器请手动输入地址。

### 3. 验收清单补充

`ACCEPTANCE.md` 新增 TLS 章节：HTTPS 页面、WSS 登录、HSTS、CLI/便携 TLS、自签证书失败提示、关闭 TLS 回退。

### 4. 版本与文档

- 版本 `2.0.0-beta.1`（根包 / cli / portable / 扩展 / lock / clientVersion 同步）；
- README、DEVELOPMENT、扩展 README 更新。

---

## 二、验证

| 项目 | 结果 |
|---|---|
| `npm test` | **64/64 通过** |
| TLS 测试 | openssl 临时自签证书：HTTPS API、HSTS、WSS 认证通过 |
| CLI/便携 | TLS URL 解析、`--tls`、IPv6 括号、URL 构建测试通过 |
| `npm run lint` | **0 error / 0 warning** |
| 插件链路 | **13/13 通过**（HTTP 模式） |
| 版本一致性 | 4 包 + lock + clientVersion 全部 `2.0.0-beta.1` |

---

## 三、兼容性

- 默认不启用 TLS：HTTP/WS 行为与 2.0-alpha4 完全一致；
- 协议、数据目录、API/WS 事件不变；
- 自签证书需客户端信任（浏览器手动信任；CLI/便携/插件需系统信任或 `NODE_EXTRA_CA_CERTS`）；
- 扫描功能只探测 HTTP（HTTPS 服务器手动输入）。

---

## 四、已知限制

- Token/密码认证尚未引入（仍为 IP 身份 + 本机信任模型）；
- DM 配对审批仍为 allow-all；
- TLS 为可选自签/自有证书，未内置证书管理；
- 人工验收清单（含 TLS 章节）尚待真实设备执行。

---

## 五、下一步（2.0-beta2 / 正式版）

1. 执行 `ACCEPTANCE.md` 全量人工验收（HTTP + TLS）；
2. 评估 Token/密码认证（在 IP 身份之上叠加，解决 IP 变更与同 IP 互信）；
3. DM 配对审批、媒体消息转发；
4. 稳定性观察后发布 2.0 正式版。
