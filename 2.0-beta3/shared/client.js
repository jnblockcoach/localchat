// CLI/便携版共用的 HTTP + WebSocket 协议客户端。
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');

const OPEN = WebSocket.OPEN;
const REQUEST_TIMEOUT_MS = 15000;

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

  // HTTP：仅 GET 自动重试，避免非幂等请求被重复执行。
  api(pathname, options = {}) {
    const method = String(options.method || 'GET').toUpperCase();
    const maxRetries = method === 'GET' ? 2 : 0;

    const doFetch = async (attempt) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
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
        if (attempt < maxRetries) {
          await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)));
          return doFetch(attempt + 1);
        }
        return { error: err.name === 'AbortError' ? '请求超时' : err.message };
      } finally {
        clearTimeout(timer);
      }
    };
    return doFetch(0);
  }

  get(pathname, query) {
    return this.api(buildUrl(pathname, query));
  }
  post(pathname, body) {
    return this.api(pathname, { method: 'POST', body: JSON.stringify(body) });
  }
  put(pathname, body) {
    return this.api(pathname, { method: 'PUT', body: JSON.stringify(body) });
  }
  del(pathname, body) {
    return this.api(pathname, { method: 'DELETE', body: body === undefined ? undefined : JSON.stringify(body) });
  }

  // ---------- 用户 ----------
  register(username) {
    return this.post('/api/users/register', { username });
  }
  login(id) {
    return this.post('/api/users/login', { id });
  }
  getUsersByIp() {
    return this.get('/api/users/by-ip');
  }
  getUser(id, userId) {
    return this.get('/api/users/me', { id, userId });
  }
  searchUsers(query, userId) {
    return this.get('/api/users/search', { q: query, userId });
  }
  getOnlineUsers(userId) {
    return this.get('/api/users/online', { userId });
  }
  updateUsername(id, username) {
    return this.put('/api/users/update', { id, username });
  }

  // ---------- 好友/拉黑 ----------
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
  rejectFriend(userId, friendId) {
    return this.post('/api/friends/reject', { userId, friendId });
  }
  deleteFriend(userId, friendId) {
    return this.del('/api/friends', { userId, friendId });
  }
  blockUser(userId, blockedUserId) {
    return this.post('/api/block/block', { userId, blockedUserId });
  }
  unblockUser(userId, blockedUserId) {
    return this.post('/api/block/unblock', { userId, blockedUserId });
  }
  getBlockedUsers(userId) {
    return this.get('/api/block', { userId });
  }

  // ---------- 群聊 ----------
  getGroups(userId) {
    return this.get('/api/groups', { userId });
  }
  getGroupInfo(groupId, userId) {
    return this.get(`/api/groups/${groupId}`, { userId });
  }
  getGroupMembers(groupId, userId) {
    return this.get(`/api/groups/${groupId}/members`, { userId });
  }
  createGroup(name, creatorId, memberIds) {
    return this.post('/api/groups/create', { name, creatorId, memberIds });
  }
  addGroupMember(groupId, userId, opUserId) {
    return this.post('/api/groups/add-member', { groupId, userId, opUserId });
  }
  removeGroupMember(groupId, userId, opUserId) {
    return this.post('/api/groups/remove-member', { groupId, userId, opUserId });
  }
  setAnnouncement(groupId, userId, announcement) {
    return this.post('/api/groups/announcement', { groupId, userId, announcement });
  }
  transferAdmin(groupId, fromUserId, toUserId) {
    return this.post('/api/groups/transfer-admin', { groupId, fromUserId, toUserId });
  }
  leaveGroup(groupId, userId) {
    return this.post('/api/groups/leave', { groupId, userId });
  }
  toggleMute(userId, groupId) {
    return this.post('/api/groups/toggle-mute', { userId, groupId });
  }
  getMuteStatus(userId, groupId) {
    return this.get(`/api/groups/${groupId}/muted`, { userId });
  }
  deleteGroup(groupId, userId) {
    return this.api(`/api/groups/${groupId}?userId=${encodeURIComponent(userId)}`, { method: 'DELETE' });
  }

  // ---------- 消息/文件 ----------
  getPrivateHistory(user1, user2, limit = 50, userId) {
    return this.get(`/api/messages/private/${user1}/${user2}`, { limit, userId });
  }
  getGroupHistory(groupId, limit = 50, userId) {
    return this.get(`/api/messages/group/${groupId}`, { limit, userId });
  }
  uploadFile(filePath, uploaderId) {
    const buffer = fs.readFileSync(filePath);
    const form = new FormData();
    form.append('file', new Blob([buffer]), path.basename(filePath));
    form.append('uploaderId', String(uploaderId));
    return fetch(`${this.baseUrl}/api/files/upload?uploaderId=${encodeURIComponent(uploaderId)}`, {
      method: 'POST',
      body: form,
    })
      .then((r) => r.json())
      .catch((err) => ({ error: err.message }));
  }

  // ---------- AI ----------
  getAiStatus(userId) {
    return this.get('/api/ai/status', { userId });
  }
  registerAi(username, registrantId) {
    return this.post('/api/ai/register', { username, registrantId });
  }
  getAiWorkspace(file, userId) {
    return this.get('/api/ai/workspace', { file, userId });
  }
  getAiPeers(userId) {
    return this.get('/api/ai/peers', { userId });
  }
  interconnectOpenClaw(targetIp, token) {
    return this.post('/api/ai/interconnect', { targetIp, token });
  }
  acceptAiPeer(targetIp, userId) {
    return this.post('/api/ai/interconnect/accept', { targetIp, userId });
  }
  disconnectAiPeer(targetIp, userId) {
    return this.post('/api/ai/interconnect/disconnect', { targetIp, userId });
  }
  rejectAiPeer(targetIp, userId) {
    return this.post('/api/ai/interconnect/reject', { targetIp, userId });
  }

  // ---------- WebSocket ----------
  wsConnect() {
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
      this.emit('ws_message', data);
    });
    this.ws.on('close', () => {
      this.emit('ws_close');
      if (this._manualClose || this._kicked) return;
      setTimeout(() => this.wsConnect(), 3000);
    });
    this.ws.on('error', () => {});
  }

  // 兼容便携版旧调用名。
  connect() {
    return this.wsConnect();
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
    this.emit('ws_send_failed', data);
    return false;
  }

  sendPrivateMsg(receiverId, content) {
    return this.wsSend({ type: 'private_msg', receiverId, content });
  }
  sendGroupMsg(groupId, content) {
    return this.wsSend({ type: 'group_msg', groupId, content });
  }
  sendFileMsg(data) {
    return this.wsSend({ type: 'file_msg', ...data });
  }
  recall(messageId) {
    return this.wsSend({ type: 'recall', messageId });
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

  setServer(host, port, tls = this.tls) {
    this.tls = !!tls;
    this._setUrls(host, port);
    this.disconnect();
    this._manualClose = false;
    this._kicked = false;
    this.wsConnect();
  }
}

module.exports = Client;
