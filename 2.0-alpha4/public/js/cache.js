// 本地缓存：按账号隔离、版本迁移、登出清理
window.CACHE = {
  MAX_PER_CONVERSATION: 100,
  CACHE_VERSION: 3,
  VERSION_KEY: 'chat_cache_version',
  USER_KEY: 'chat_current_user',

  key(uid, type, id) {
    return `chat_cache_${uid}_${type}_${id}`;
  },

  getMessages(uid, type, id) {
    try {
      const raw = localStorage.getItem(this.key(uid, type, id));
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  },

  setMessages(uid, type, id, messages) {
    if (!Array.isArray(messages)) return;
    try {
      localStorage.setItem(this.key(uid, type, id), JSON.stringify(messages.slice(-this.MAX_PER_CONVERSATION)));
    } catch {}
  },

  addMessage(uid, type, id, message) {
    const list = this.getMessages(uid, type, id);
    if (!list.some((m) => Number(m.id) === Number(message.id))) {
      list.push(message);
      this.setMessages(uid, type, id, list);
    }
  },

  updateMessage(uid, type, id, messageId, updates) {
    const list = this.getMessages(uid, type, id);
    const index = list.findIndex((m) => Number(m.id) === Number(messageId));
    if (index === -1) return;
    list[index] = { ...list[index], ...updates };
    this.setMessages(uid, type, id, list);
  },

  clear(uid, type, id) {
    localStorage.removeItem(this.key(uid, type, id));
  },

  clearUserCaches(uid) {
    const prefix = `chat_cache_${uid}_`;
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(prefix)) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
  },

  saveUser(user) {
    try {
      localStorage.setItem(this.USER_KEY, JSON.stringify(user));
    } catch {}
  },

  loadUser() {
    try {
      const raw = localStorage.getItem(this.USER_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  },

  clearUser() {
    localStorage.removeItem(this.USER_KEY);
  },

  // 缓存结构升级时清理旧聊天缓存
  checkVersion() {
    const version = parseInt(localStorage.getItem(this.VERSION_KEY), 10);
    if (version === this.CACHE_VERSION) return;
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('chat_cache_')) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
    localStorage.setItem(this.VERSION_KEY, String(this.CACHE_VERSION));
  },
};
