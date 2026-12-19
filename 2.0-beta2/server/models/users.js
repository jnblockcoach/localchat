// 用户模型（全部 SQL 参数化；入参由路由/WS 校验层保证）
const { getDb } = require('../db');
const logger = require('../logger');

const Users = {
  byId(id) {
    return getDb().prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
  },

  byDisplayId(displayId) {
    return getDb().prepare('SELECT * FROM users WHERE display_id = ?').get(displayId) || null;
  },

  byIp(ip) {
    return getDb().prepare('SELECT * FROM users WHERE ip = ? ORDER BY id ASC').all(ip);
  },

  // 本机账号列表：普通账号附 IP-序号，AI 账号 ip_index=0
  byIpWithIndex(ip) {
    let n = 0;
    return this.byIp(ip).map((u) => {
      if (u.is_ai) return { ...u, ip_index: 0 };
      n++;
      return { ...u, ip_index: n };
    });
  },

  search(query) {
    const escaped = String(query).replace(/[\\%_]/g, (m) => '\\' + m);
    const like = `%${escaped}%`;
    return getDb()
      .prepare(
        "SELECT id, ip, username FROM users WHERE ip LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\' LIMIT 20"
      )
      .all(like, like);
  },

  // 未登录的登录页搜索只能看到来源 IP 的账号，避免公开枚举全部用户。
  searchByIp(ip, query) {
    const escaped = String(query).replace(/[\\%_]/g, (m) => '\\' + m);
    const like = `%${escaped}%`;
    return getDb()
      .prepare(
        "SELECT id, ip, username FROM users WHERE ip = ? AND (ip LIKE ? ESCAPE '\\' OR username LIKE ? ESCAPE '\\') LIMIT 20"
      )
      .all(ip, like, like);
  },

  create(ip, username) {
    const result = getDb().prepare('INSERT INTO users (ip, username) VALUES (?, ?)').run(ip, username);
    logger.info(`用户注册: id=${result.lastInsertRowid} ip=${ip}`);
    return { id: Number(result.lastInsertRowid), ip, username };
  },

  createAi(ip, username) {
    const count = getDb()
      .prepare('SELECT COUNT(*) AS c FROM users WHERE ip = ? AND is_ai = 1')
      .get(ip).c;
    const displayId = `openclaw-${ip}-${count + 1}`;
    const result = getDb()
      .prepare('INSERT INTO users (ip, username, is_ai, display_id) VALUES (?, ?, 1, ?)')
      .run(ip, username, displayId);
    logger.info(`AI 助理注册: id=${result.lastInsertRowid} display_id=${displayId}`);
    return { id: Number(result.lastInsertRowid), ip, username, is_ai: 1, display_id: displayId };
  },

  findAi() {
    return getDb().prepare('SELECT * FROM users WHERE is_ai = 1 ORDER BY id ASC LIMIT 1').get() || null;
  },

  updateName(id, username) {
    getDb().prepare('UPDATE users SET username = ? WHERE id = ?').run(username, id);
    return this.byId(id);
  },

  accountIndex(ip, id) {
    const row = getDb()
      .prepare('SELECT COUNT(*) AS c FROM users WHERE ip = ? AND is_ai = 0 AND id <= ?')
      .get(ip, id);
    return row ? row.c : 1;
  },
};

module.exports = Users;
