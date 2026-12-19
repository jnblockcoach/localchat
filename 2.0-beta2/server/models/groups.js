// 群聊模型
const fs = require('fs');
const path = require('path');
const { getDb, tx } = require('../db');
const config = require('../config');
const logger = require('../logger');

const Groups = {
  create(name, creatorId, memberIds) {
    const groupId = tx((db) => {
      const result = db.prepare('INSERT INTO groups (name, creator_id) VALUES (?, ?)').run(name, creatorId);
      const id = Number(result.lastInsertRowid);
      db.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id, role) VALUES (?, ?, 'admin')").run(
        id,
        creatorId
      );
      const insertMember = db.prepare(
        "INSERT OR IGNORE INTO group_members (group_id, user_id, role) VALUES (?, ?, 'member')"
      );
      for (const memberId of new Set(memberIds)) {
        if (memberId !== creatorId) insertMember.run(id, memberId);
      }
      return id;
    });
    logger.info(`群聊已创建: id=${groupId} creator=${creatorId} members=${memberIds.length + 1}`);
    return this.byId(groupId);
  },

  byId(groupId) {
    return getDb().prepare('SELECT * FROM groups WHERE id = ?').get(groupId) || null;
  },

  listForUser(userId) {
    return getDb()
      .prepare(
        `SELECT g.id, g.name, g.creator_id, g.announcement, g.created_at,
           (SELECT COUNT(*) FROM group_members WHERE group_id = g.id) AS member_count,
           (SELECT role FROM group_members WHERE group_id = g.id AND user_id = ?) AS my_role,
           (SELECT 1 FROM group_mutes WHERE group_id = g.id AND user_id = ?) AS is_muted
         FROM groups g JOIN group_members gm ON gm.group_id = g.id
         WHERE gm.user_id = ?
         ORDER BY g.created_at DESC`
      )
      .all(userId, userId, userId);
  },

  members(groupId) {
    return getDb()
      .prepare(
        `SELECT u.id, u.ip, u.username, gm.role, gm.joined_at
         FROM group_members gm JOIN users u ON u.id = gm.user_id
         WHERE gm.group_id = ?`
      )
      .all(groupId);
  },

  role(groupId, userId) {
    const row = getDb()
      .prepare('SELECT role FROM group_members WHERE group_id = ? AND user_id = ?')
      .get(groupId, userId);
    return row ? row.role : null;
  },

  isAdmin(groupId, userId) {
    return this.role(groupId, userId) === 'admin';
  },

  addMember(groupId, userId) {
    getDb()
      .prepare("INSERT OR IGNORE INTO group_members (group_id, user_id, role) VALUES (?, ?, 'member')")
      .run(groupId, userId);
  },

  removeMember(groupId, userId) {
    const db = getDb();
    db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, userId);
    db.prepare('DELETE FROM group_mutes WHERE group_id = ? AND user_id = ?').run(groupId, userId);
  },

  // 普通成员主动退群；创建者必须先转让或解散。
  leave(groupId, userId) {
    const group = this.byId(groupId);
    if (!group) return { error: 'not_found' };
    if (Number(group.creator_id) === Number(userId)) return { error: 'creator' };
    if (!this.role(groupId, userId)) return { error: 'not_member' };
    this.removeMember(groupId, userId);
    return { group };
  },

  delete(groupId, userId) {
    const group = this.byId(groupId);
    if (!group || Number(group.creator_id) !== Number(userId)) return null;

    const fileIds = tx((db) => {
      const ids = db
        .prepare('SELECT DISTINCT file_id FROM messages WHERE group_id = ? AND file_id IS NOT NULL')
        .all(groupId)
        .map((row) => row.file_id);
      db.prepare('DELETE FROM messages WHERE group_id = ?').run(groupId);
      db.prepare('DELETE FROM group_mutes WHERE group_id = ?').run(groupId);
      db.prepare('DELETE FROM group_members WHERE group_id = ?').run(groupId);
      db.prepare('DELETE FROM groups WHERE id = ?').run(groupId);
      return ids;
    });

    // 事务提交后再删物理文件；仅当文件不再被任何消息引用
    const db = getDb();
    for (const fileId of fileIds) {
      if (db.prepare('SELECT 1 FROM messages WHERE file_id = ? LIMIT 1').get(fileId)) continue;
      const file = db.prepare('SELECT * FROM files WHERE id = ?').get(fileId);
      if (!file) continue;
      try {
        fs.unlinkSync(path.join(config.FILES_DIR, file.stored_name));
      } catch {}
      db.prepare('DELETE FROM files WHERE id = ?').run(fileId);
    }
    logger.info(`群聊已删除: id=${groupId} by=${userId}`);
    return true;
  },

  setAnnouncement(groupId, userId, announcement) {
    const group = this.byId(groupId);
    if (!group || Number(group.creator_id) !== Number(userId)) return null;
    getDb().prepare('UPDATE groups SET announcement = ? WHERE id = ?').run(announcement, groupId);
    return this.byId(groupId);
  },

  transfer(groupId, fromUserId, toUserId) {
    const group = this.byId(groupId);
    if (!group || Number(group.creator_id) !== Number(fromUserId)) return null;
    if (!this.role(groupId, toUserId)) return null;
    tx((db) => {
      db.prepare("UPDATE group_members SET role = 'member' WHERE group_id = ? AND user_id = ?").run(
        groupId,
        fromUserId
      );
      db.prepare("UPDATE group_members SET role = 'admin' WHERE group_id = ? AND user_id = ?").run(
        groupId,
        toUserId
      );
      db.prepare('UPDATE groups SET creator_id = ? WHERE id = ?').run(toUserId, groupId);
    });
    return this.byId(groupId);
  },

  isMuted(userId, groupId) {
    return !!getDb()
      .prepare('SELECT 1 FROM group_mutes WHERE user_id = ? AND group_id = ?')
      .get(userId, groupId);
  },

  toggleMute(userId, groupId) {
    if (this.isMuted(userId, groupId)) {
      getDb().prepare('DELETE FROM group_mutes WHERE user_id = ? AND group_id = ?').run(userId, groupId);
      return false;
    }
    getDb().prepare('INSERT OR IGNORE INTO group_mutes (user_id, group_id) VALUES (?, ?)').run(userId, groupId);
    return true;
  },
};

module.exports = Groups;
