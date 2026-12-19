// 消息模型
const { getDb } = require('../db');
const logger = require('../logger');

const FILE_COLUMNS = 'id, original_name, mime_type, size, uploader_id, created_at';

function redactRecalled(msg) {
  if (!msg || msg.status !== 'recalled') return msg;
  return { ...msg, content: '', file_id: null, file: null };
}

function attachFile(msg) {
  if (msg && msg.file_id && msg.status !== 'recalled') {
    msg.file = getDb().prepare(`SELECT ${FILE_COLUMNS} FROM files WHERE id = ?`).get(msg.file_id) || null;
  }
  return redactRecalled(msg);
}

function attachFiles(messages) {
  const stmt = getDb().prepare(`SELECT ${FILE_COLUMNS} FROM files WHERE id = ?`);
  for (const msg of messages) {
    if (msg.status === 'recalled') continue;
    if (msg.file_id) msg.file = stmt.get(msg.file_id) || null;
  }
  return messages.map(redactRecalled);
}

const Messages = {
  create({ type, senderId, receiverId, groupId, content, fileId }) {
    const result = getDb()
      .prepare(
        `INSERT INTO messages (type, sender_id, receiver_id, group_id, content, file_id)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(type, senderId, receiverId || null, groupId || null, content, fileId || null);
    const msg = this.byId(Number(result.lastInsertRowid));
    logger.info(`消息已保存: id=${msg.id} type=${type} sender=${senderId}`);
    return msg;
  },

  byId(id) {
    const msg = getDb()
      .prepare(
        `SELECT m.*, u.username AS sender_name, u.ip AS sender_ip
         FROM messages m JOIN users u ON u.id = m.sender_id
         WHERE m.id = ?`
      )
      .get(id);
    return msg ? attachFile(msg) : null;
  },

  historyPrivate(user1, user2, limit, offset) {
    const messages = getDb()
      .prepare(
        `SELECT m.*, u.username AS sender_name, u.ip AS sender_ip
         FROM messages m JOIN users u ON u.id = m.sender_id
         WHERE m.type = 'private'
           AND ((m.sender_id = ? AND m.receiver_id = ?) OR (m.sender_id = ? AND m.receiver_id = ?))
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(user1, user2, user2, user1, limit, offset)
      .reverse();
    return attachFiles(messages);
  },

  historyGroup(groupId, limit, offset) {
    const messages = getDb()
      .prepare(
        `SELECT m.*, u.username AS sender_name, u.ip AS sender_ip
         FROM messages m JOIN users u ON u.id = m.sender_id
         WHERE m.type = 'group' AND m.group_id = ?
         ORDER BY m.created_at DESC, m.id DESC
         LIMIT ? OFFSET ?`
      )
      .all(groupId, limit, offset)
      .reverse();
    return attachFiles(messages);
  },

  // 撤回：仅发送者、2 分钟内、未撤回
  recall(messageId, userId) {
    const msg = getDb().prepare('SELECT * FROM messages WHERE id = ?').get(messageId);
    if (!msg) return null;
    if (Number(msg.sender_id) !== Number(userId)) return null;
    if (msg.status === 'recalled') return null;

    const diffMs = Date.now() - new Date(msg.created_at + 'Z').getTime();
    if (!Number.isFinite(diffMs) || diffMs > 120000) return null;

    getDb().prepare("UPDATE messages SET status = 'recalled' WHERE id = ?").run(messageId);
    return this.byId(messageId);
  },
};

module.exports = Messages;
