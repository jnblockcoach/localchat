// REST API 封装：统一错误处理 + query 编码
// 约定：所有方法返回解析后的 JSON（含 { error } 时由调用方处理），不抛异常。
window.API = (() => {
  const REQUEST_TIMEOUT_MS = 15000;
  const UPLOAD_TIMEOUT_MS = 120000;

  function buildUrl(path, query) {
    if (!query) return path;
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      params.set(key, String(value));
    }
    const qs = params.toString();
    return qs ? `${path}${path.includes('?') ? '&' : '?'}${qs}` : path;
  }

  async function request(path, { method = 'GET', body, query } = {}) {
    const options = { method };
    if (body !== undefined) {
      options.headers = { 'Content-Type': 'application/json' };
      options.body = JSON.stringify(body);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(buildUrl(path, query), { ...options, signal: controller.signal });
      const text = await res.text();
      try {
        return JSON.parse(text);
      } catch {
        return { error: `服务器响应异常 (HTTP ${res.status})` };
      }
    } catch (err) {
      return { error: err && err.name === 'AbortError' ? '请求超时' : '无法连接服务器' };
    } finally {
      clearTimeout(timer);
    }
  }

  const get = (path, query) => request(path, { query });
  const post = (path, body) => request(path, { method: 'POST', body });
  const put = (path, body) => request(path, { method: 'PUT', body });
  const del = (path, body) => request(path, { method: 'DELETE', body });

  return {
    // 用户
    getUser: (id, userId) => get('/api/users/me', { id, userId }),
    register: (username) => post('/api/users/register', { username }),
    login: (id) => post('/api/users/login', { id }),
    updateUsername: (id, username) => put('/api/users/update', { id, username }),
    searchUsers: (q, userId) => get('/api/users/search', { q, userId }),
    getUsersByIp: () => get('/api/users/by-ip'),
    getOnlineUsers: (userId) => get('/api/users/online', { userId }),

    // 好友
    getFriends: (userId) => get('/api/friends', { userId }),
    getPendingRequests: (userId) => get('/api/friends/pending', { userId }),
    getSentRequests: (userId) => get('/api/friends/sent', { userId }),
    addFriend: (userId, friendId) => post('/api/friends/add', { userId, friendId }),
    acceptFriend: (userId, friendId) => post('/api/friends/accept', { userId, friendId }),
    rejectFriend: (userId, friendId) => post('/api/friends/reject', { userId, friendId }),
    deleteFriend: (userId, friendId) => del('/api/friends', { userId, friendId }),

    // 拉黑
    getBlockedUsers: (userId) => get('/api/block', { userId }),
    blockUser: (userId, blockedUserId) => post('/api/block/block', { userId, blockedUserId }),
    unblockUser: (userId, blockedUserId) => post('/api/block/unblock', { userId, blockedUserId }),

    // 群聊
    getGroups: (userId) => get('/api/groups', { userId }),
    getGroupInfo: (groupId, userId) => get(`/api/groups/${groupId}`, { userId }),
    getGroupMembers: (groupId, userId) => get(`/api/groups/${groupId}/members`, { userId }),
    createGroup: (name, creatorId, memberIds) => post('/api/groups/create', { name, creatorId, memberIds }),
    addGroupMember: (groupId, userId, opUserId) => post('/api/groups/add-member', { groupId, userId, opUserId }),
    removeGroupMember: (groupId, userId, opUserId) => post('/api/groups/remove-member', { groupId, userId, opUserId }),
    setAnnouncement: (groupId, userId, announcement) => post('/api/groups/announcement', { groupId, userId, announcement }),
    transferAdmin: (groupId, fromUserId, toUserId) => post('/api/groups/transfer-admin', { groupId, fromUserId, toUserId }),
    leaveGroup: (groupId, userId) => post('/api/groups/leave', { groupId, userId }),
    toggleMute: (userId, groupId) => post('/api/groups/toggle-mute', { userId, groupId }),
    getMuteStatus: (userId, groupId) => get(`/api/groups/${groupId}/muted`, { userId }),
    deleteGroup: (groupId, userId) => request(`/api/groups/${groupId}`, { method: 'DELETE', query: { userId } }),

    // 消息
    recallMessage: (messageId, userId) => post('/api/messages/recall', { messageId, userId }),
    getPrivateHistory: (userId1, userId2, limit = 100, userId) =>
      get(`/api/messages/private/${userId1}/${userId2}`, { limit, userId }),
    getGroupHistory: (groupId, limit = 100, userId) => get(`/api/messages/group/${groupId}`, { limit, userId }),

    // 文件
    uploadFile: async (file, uploaderId) => {
      const form = new FormData();
      form.append('file', file);
      form.append('uploaderId', String(uploaderId));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
      try {
        const res = await fetch(`/api/files/upload?uploaderId=${encodeURIComponent(uploaderId)}`, {
          method: 'POST',
          body: form,
          signal: controller.signal,
        });
        const text = await res.text();
        try {
          return JSON.parse(text);
        } catch {
          return { error: `服务器响应异常 (HTTP ${res.status})` };
        }
      } catch (err) {
        return { error: err && err.name === 'AbortError' ? '上传超时' : '无法连接服务器' };
      } finally {
        clearTimeout(timer);
      }
    },
    getFileInfo: (fileId, userId) => get(`/api/files/${fileId}/info`, { userId }),

    // AI
    getAiStatus: (userId) => get('/api/ai/status', { userId }),
    registerAi: (username, registrantId) => post('/api/ai/register', { username, registrantId }),
    getAiWorkspace: (file, userId) => get('/api/ai/workspace', { file, userId }),
    getAiPeers: (userId) => get('/api/ai/peers', { userId }),
    interconnectOpenClaw: (targetIp, token) => post('/api/ai/interconnect', { targetIp, token }),
    acceptAiPeer: (targetIp, userId) => post('/api/ai/interconnect/accept', { targetIp, userId }),
    disconnectAiPeer: (targetIp, userId) => post('/api/ai/interconnect/disconnect', { targetIp, userId }),
    rejectAiPeer: (targetIp, userId) => post('/api/ai/interconnect/reject', { targetIp, userId }),
  };
})();
