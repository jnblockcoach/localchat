// 便携版协议客户端：HTTP + WebSocket（仅好友功能）
const WebSocket = require('ws');

const OPEN = WebSocket.OPEN;
const TIMEOUT_MS = 15000;

function buildUrl(pathname, query) {
  if (!query) return pathname;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue;
    params.set(key, String(value));
  }
  const qs = params.toString();
  return qs ? `${pathname}${pathname.includes('?') ? '&' : '?'}${qs}` : pathname;
}

class Client {
  constructor(host, port, tls = false) {
    this.tls = !!tls;
    this._setUrls(host, port);
    this.ws = null;
    this.user = null;
    this.handlers = {};
    this._manualClose = false;
    this._kicked = false;
  }

  _setUrls(host, port) {
    const value = String(host);
    const wrapped = value.includes(':') && !value.startsWith('[') ? `[${value}]` : value;
    this.baseUrl = `${this.tls ? 'https' : 'http'}://${wrapped}:${port}`;
    this.wsUrl = `${this.tls ? 'wss' : 'ws'}://${wrapped}:${port}`;
  }

  async api(pathname, options = {}) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(`${this.baseUrl}${pathname}`, {
        headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
        ...options,
        signal: controller.signal,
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

  get(pathname, query) {
    return this.api(buildUrl(pathname, query));
  }
  post(pathname, body) {
    return this.api(pathname, { method: 'POST', body: JSON.stringify(body) });
  }

  register(username) {
    return this.post('/api/users/register', { username });
  }
  login(id) {
    return this.post('/api/users/login', { id });
  }
  getUsersByIp() {
    return this.get('/api/users/by-ip');
  }
  getUser(id) {
    return this.get('/api/users/me', { id });
  }
  getFriends(userId) {
    return this.get('/api/friends', { userId });
  }
  getPendingRequests(userId) {
    return this.get('/api/friends/pending', { userId });
  }
  addFriend(userId, friendId) {
    return this.post('/api/friends/add', { userId, friendId });
  }
  acceptFriend(userId, friendId) {
    return this.post('/api/friends/accept', { userId, friendId });
  }
  getPrivateHistory(user1, user2, limit = 50, userId) {
    return this.get(`/api/messages/private/${user1}/${user2}`, { limit, userId });
  }

  connect() {
    if (this._manualClose) return;
    if (this.ws && (this.ws.readyState === OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
    }
    this.ws = new WebSocket(this.wsUrl);
    this.ws.on('open', () => {
      this.emit('ws_open');
      if (this.user) this.ws.send(JSON.stringify({ type: 'auth', userId: this.user.id }));
    });
    this.ws.on('message', (raw) => {
      let data;
      try {
        data = JSON.parse(raw.toString());
      } catch {
        return;
      }
      if (data.type === 'kicked') this._kicked = true;
      const handler = this.handlers[data.type];
      if (handler) handler(data);
    });
    this.ws.on('close', () => {
      this.emit('ws_close');
      if (this._manualClose || this._kicked) return;
      setTimeout(() => this.connect(), 3000);
    });
    this.ws.on('error', () => {});
  }

  wsAuth() {
    if (this.ws && this.ws.readyState === OPEN && this.user) {
      this.ws.send(JSON.stringify({ type: 'auth', userId: this.user.id }));
    }
  }

  wsSend(data) {
    if (this.ws && this.ws.readyState === OPEN) {
      this.ws.send(JSON.stringify(data));
      return true;
    }
    return false;
  }

  sendPrivateMsg(receiverId, content) {
    return this.wsSend({ type: 'private_msg', receiverId, content });
  }

  on(type, handler) {
    this.handlers[type] = handler;
  }
  emit(type, data) {
    const handler = this.handlers[type];
    if (handler) handler(data);
  }

  disconnect() {
    this._manualClose = true;
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
  }
}

module.exports = Client;
