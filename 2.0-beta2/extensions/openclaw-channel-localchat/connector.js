// LocalChat 连接核心：AI 账号发现 + WS 收发 + 群聊 @ 过滤 + 断线重连
// 独立于 OpenClaw SDK，可单独测试（test/test-connector.js）
import WebSocket from 'ws';

const OPEN = 1;

export class LocalChatConnector {
  constructor({ serverUrl, botUserId = null, botUsername = 'AI助手', mentionOnly = true, log = console.log }) {
    this.serverUrl = String(serverUrl || 'http://127.0.0.1:3000').replace(/\/+$/, '');
    this.wsUrl = this.serverUrl.replace(/^http/, 'ws');
    this.botUserId = botUserId;
    this.botUsername = botUsername;
    this.mentionOnly = mentionOnly;
    this.log = log;
    this.ws = null;
    this.user = null;
    this.handlers = [];
    this.stopped = false;
    this.reconnectTimer = null;
    this._kicked = false;
  }

  async api(path, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(`${this.serverUrl}${path}`, {
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
        signal: controller.signal,
        ...options,
      });
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch {
        return { error: `服务器响应异常 (HTTP ${res.status})` };
      }
    } catch (err) {
      return { error: err.name === 'AbortError' ? '请求超时' : err.message };
    } finally {
      clearTimeout(timer);
    }
  }

  // 区分「服务器不可达」与「AI 未注册」
  async queryAiAccount() {
    const res = await this.api('/api/ai/status');
    if (!res || res.error) return { reachable: false, account: null, error: (res && res.error) || '无响应' };
    return { reachable: true, account: res.account && res.account.id ? res.account : null };
  }

  async findAiAccount() {
    const { account } = await this.queryAiAccount();
    if (!account) return null;
    this.botUserId = account.id;
    this.user = account;
    // 以服务器上的实际昵称为准，避免配置名与注册名不一致导致群聊 @ 过滤失效。
    this.botUsername = account.username || this.botUsername;
    return this.user;
  }

  // 服务器不可达时持续 5 秒退避重试；账号不存在则等待手工注册
  async _safeReconnect() {
    if (this.stopped) return;
    clearTimeout(this.reconnectTimer);
    try {
      const { reachable, account, error } = await this.queryAiAccount();
      if (!reachable) {
        this.log(`[localchat] 服务器不可达（${error}），5 秒后重试重连`);
        if (!this.stopped) this.reconnectTimer = setTimeout(() => this._safeReconnect(), 5000);
        return;
      }
      if (!account) {
        this.log('[localchat] AI 助理账号不存在（等待手工注册），10 秒后重试');
        if (!this.stopped) this.reconnectTimer = setTimeout(() => this._safeReconnect(), 10000);
        return;
      }
      this.botUserId = account.id;
      this.user = account;
      this.connect();
    } catch (err) {
      this.log('[localchat] 重连前检查失败: ' + err.message + '，5 秒后重试');
      if (!this.stopped) this.reconnectTimer = setTimeout(() => this._safeReconnect(), 5000);
    }
  }

  async start() {
    this._kicked = false;
    const account = await this.findAiAccount();
    if (!account) {
      this.log('[localchat] 尚未注册 AI 助理（请在 LocalChat 界面手动注册）');
      return null;
    }
    this.log(`[localchat] AI 助理就绪: ${account.username} (#${account.id}) @ ${this.serverUrl}`);
    this.connect();
    return account;
  }

  connect() {
    if (this.stopped || !this.user) return;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
    }

    const ws = new WebSocket(this.wsUrl);
    this.ws = ws;
    ws.on('open', () => {
      this.log('[localchat] WS 已连接');
      ws.send(JSON.stringify({ type: 'auth', userId: this.user.id }));
    });
    ws.on('message', (raw) => this._onMessage(raw));
    ws.on('close', () => {
      // 旧连接被替换时的 close 不触发重连
      if (this.ws !== ws) return;
      if (this._kicked) {
        this.log('[localchat] 账号已被其他连接顶替，停止自动重连');
        return;
      }
      this.log('[localchat] WS 断开，3 秒后重连');
      if (!this.stopped) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = setTimeout(() => this._safeReconnect(), 3000);
      }
    });
    ws.on('error', () => {});
  }

  _onMessage(raw) {
    let data;
    try {
      data = JSON.parse(raw.toString());
    } catch {
      return;
    }
    try {
      this._handleMessage(data);
    } catch (err) {
      this.log('[localchat] 消息处理异常: ' + err.message);
    }
  }

  _handleMessage(data) {
    if (!this.user) return;
    if (data.type === 'new_private_msg' || data.type === 'new_group_msg') {
      const msg = data.message;
      if (!msg) return;
      // 过滤机器人自己的回显，避免自循环
      if (Number(msg.sender_id) === Number(this.user.id)) return;

      const isGroup = msg.type === 'group';
      if (isGroup && this.mentionOnly && !String(msg.content || '').includes('@' + this.botUsername)) return;

      const chatId = isGroup ? msg.group_id : (
        Number(msg.sender_id) === Number(this.user.id) ? msg.receiver_id : msg.sender_id
      );
      const inbound = {
        type: isGroup ? 'group' : 'private',
        chatId,
        groupId: isGroup ? msg.group_id : null,
        senderId: msg.sender_id,
        senderName: msg.sender_name || '#' + msg.sender_id,
        content: msg.content,
        messageId: msg.id,
        createdAt: msg.created_at,
      };
      for (const handler of this.handlers) {
        try {
          handler(inbound);
        } catch (err) {
          this.log('[localchat] 消息处理器异常: ' + err.message);
        }
      }
    } else if (data.type === 'kicked') {
      this._kicked = true;
      this.log(`[localchat] 账号已被其他设备登录顶替，停止自动重连${data.userId ? ` (userId=${data.userId})` : ''}`);
    } else if (data.type === 'error') {
      this.log('[localchat] 服务器错误: ' + (data.message || ''));
    }
  }

  onMessage(handler) {
    this.handlers.push(handler);
  }

  sendText({ type, chatId, content }) {
    if (!this.ws || this.ws.readyState !== OPEN) return false;
    const payload = type === 'group'
      ? { type: 'group_msg', groupId: chatId, content }
      : { type: 'private_msg', receiverId: chatId, content };
    this.ws.send(JSON.stringify(payload));
    return true;
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }
}
