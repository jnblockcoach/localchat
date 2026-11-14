// 拉黑模型
const { getDb } = require('../db');

const Blocks = {
  block(userId, blockedUserId) {
    getDb()
      .prepare('INSERT OR IGNORE INTO blocked_users (user_id, blocked_user_id) VALUES (?, ?)')
      .run(userId, blockedUserId);
  },

  unblock(userId, blockedUserId) {
    getDb()
      .prepare('DELETE FROM blocked_users WHERE user_id = ? AND blocked_user_id = ?')
      .run(userId, blockedUserId);
  },

  list(userId) {
    return getDb()
      .prepare(
        `SELECT u.id, u.ip, u.username, b.created_at AS blocked_since
         FROM blocked_users b JOIN users u ON u.id = b.blocked_user_id
         WHERE b.user_id = ? ORDER BY b.created_at DESC`
      )
      .all(userId);
  },

  // ownerId 是否拉黑了 targetId
  hasBlocked(ownerId, targetId) {
    return !!getDb()
      .prepare('SELECT 1 FROM blocked_users WHERE user_id = ? AND blocked_user_id = ?')
      .get(ownerId, targetId);
  },
};

module.exports = Blocks;
