// 文件模型与访问控制
const { getDb } = require('../db');

const Files = {
  create(originalName, storedName, mimeType, size, uploaderId) {
    const result = getDb()
      .prepare(
        `INSERT INTO files (original_name, stored_name, mime_type, size, uploader_id)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(originalName, storedName, mimeType, size, uploaderId);
    return this.byId(Number(result.lastInsertRowid));
  },

  byId(id) {
    return getDb().prepare('SELECT * FROM files WHERE id = ?').get(id) || null;
  },

  // 对外投影：不暴露内部存储名
  publicView(file) {
    if (!file) return null;
    const view = { ...file };
    delete view.stored_name;
    return view;
  },

  // 上传者本人，或存在一条“本人是相关方”的引用消息（私聊双方 / 群成员）
  canAccess(fileId, userId) {
    const file = this.byId(fileId);
    if (!file) return false;
    if (Number(file.uploader_id) === Number(userId)) return true;
    const row = getDb()
      .prepare(
        `SELECT 1 FROM messages m
         WHERE m.file_id = ?
           AND m.status = 'sent'
           AND (
             (m.type = 'private' AND (m.sender_id = ? OR m.receiver_id = ?))
             OR (m.type = 'group' AND EXISTS (
               SELECT 1 FROM group_members gm WHERE gm.group_id = m.group_id AND gm.user_id = ?
             ))
           )
         LIMIT 1`
      )
      .get(fileId, userId, userId, userId);
    return !!row;
  },
};

module.exports = Files;
