// 好友模型
const { getDb } = require('../db');

const Friends = {
  relationship(a, b) {
    return (
      getDb()
        .prepare(
          'SELECT * FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)'
        )
        .get(a, b, b, a) || null
    );
  },

  list(userId) {
    return getDb()
      .prepare(
        `SELECT u.id, u.ip, u.username, f.created_at AS friend_since
         FROM friends f JOIN users u ON u.id = f.friend_id
         WHERE f.user_id = ? AND f.status = 'accepted'`
      )
      .all(userId);
  },

  pending(userId) {
    return getDb()
      .prepare(
        `SELECT f.id AS request_id, u.id, u.ip, u.username, f.created_at
         FROM friends f JOIN users u ON u.id = f.user_id
         WHERE f.friend_id = ? AND f.status = 'pending'`
      )
      .all(userId);
  },

  sent(userId) {
    return getDb()
      .prepare(
        `SELECT f.id AS request_id, u.id, u.ip, u.username, f.created_at
         FROM friends f JOIN users u ON u.id = f.friend_id
         WHERE f.user_id = ? AND f.status = 'pending'`
      )
      .all(userId);
  },

  sendRequest(userId, friendId) {
    const result = getDb()
      .prepare("INSERT INTO friends (user_id, friend_id, status) VALUES (?, ?, 'pending')")
      .run(userId, friendId);
    return { id: Number(result.lastInsertRowid), userId, friendId, status: 'pending' };
  },

  // friendId 为请求方；userId 为当前操作者（被请求方）
  accept(userId, friendId) {
    const existing = getDb()
      .prepare('SELECT * FROM friends WHERE user_id = ? AND friend_id = ?')
      .get(friendId, userId);
    if (!existing) return null;
    const db = getDb();
    db.prepare("UPDATE friends SET status = 'accepted' WHERE user_id = ? AND friend_id = ?").run(friendId, userId);
    db.prepare("INSERT OR IGNORE INTO friends (user_id, friend_id, status) VALUES (?, ?, 'accepted')").run(
      userId,
      friendId
    );
    return { userId, friendId, status: 'accepted' };
  },

  reject(userId, friendId) {
    const result = getDb()
      .prepare("DELETE FROM friends WHERE user_id = ? AND friend_id = ? AND status = 'pending'")
      .run(friendId, userId);
    return result.changes > 0;
  },

  remove(userId, friendId) {
    getDb()
      .prepare('DELETE FROM friends WHERE (user_id = ? AND friend_id = ?) OR (user_id = ? AND friend_id = ?)')
      .run(userId, friendId, friendId, userId);
  },

  autoFriend(a, b) {
    const db = getDb();
    db.prepare("INSERT OR IGNORE INTO friends (user_id, friend_id, status) VALUES (?, ?, 'accepted')").run(a, b);
    db.prepare("INSERT OR IGNORE INTO friends (user_id, friend_id, status) VALUES (?, ?, 'accepted')").run(b, a);
  },
};

module.exports = Friends;
