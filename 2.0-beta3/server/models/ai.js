// AI 互联（ai_peers）模型
const { getDb } = require('../db');

const Ai = {
  peers() {
    return getDb().prepare('SELECT * FROM ai_peers ORDER BY id ASC').all();
  },

  peer(ip) {
    return getDb().prepare('SELECT * FROM ai_peers WHERE ip = ?').get(ip) || null;
  },

  pending(ip) {
    return getDb().prepare("SELECT * FROM ai_peers WHERE ip = ? AND status = 'pending'").get(ip) || null;
  },

  acceptedOtherThan(ip) {
    return (
      getDb().prepare("SELECT * FROM ai_peers WHERE status = 'accepted' AND ip != ?").get(ip) || null
    );
  },

  insertPending(ip, token) {
    getDb()
      .prepare("INSERT INTO ai_peers (ip, status, token) VALUES (?, 'pending', ?)")
      .run(ip, token || null);
  },

  refreshPending(ip, token) {
    getDb()
      .prepare("UPDATE ai_peers SET created_at = datetime('now'), token = ? WHERE ip = ? AND status = 'pending'")
      .run(token || null, ip);
  },

  accept(ip) {
    getDb()
      .prepare("UPDATE ai_peers SET status = 'accepted', accepted_at = datetime('now') WHERE ip = ?")
      .run(ip);
  },

  remove(ip) {
    getDb().prepare('DELETE FROM ai_peers WHERE ip = ?').run(ip);
  },
};

module.exports = Ai;
