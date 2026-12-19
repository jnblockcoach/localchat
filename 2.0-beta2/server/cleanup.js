// 孤儿文件清理：过期且无消息引用的 DB 记录 + 磁盘孤儿
const fs = require('fs');
const path = require('path');
const { getDb } = require('./db');
const config = require('./config');
const logger = require('./logger');

function cutoff() {
  return new Date(Date.now() - config.CLEANUP.maxAgeMs).toISOString().slice(0, 19).replace('T', ' ');
}

function cleanupOrphanFiles() {
  const db = getDb();
  let removed = 0;

  // 1) 过期且无任何消息引用
  const orphans = db
    .prepare(
      `SELECT f.* FROM files f
       WHERE f.created_at < ?
         AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.file_id = f.id)`
    )
    .all(cutoff());

  for (const file of orphans) {
    try {
      fs.unlinkSync(path.join(config.FILES_DIR, file.stored_name));
    } catch {}
    db.prepare('DELETE FROM files WHERE id = ?').run(file.id);
    removed++;
  }

  // 2) 磁盘上无 DB 记录的过期文件
  try {
    const known = new Set(db.prepare('SELECT stored_name FROM files').all().map((r) => r.stored_name));
    for (const name of fs.readdirSync(config.FILES_DIR)) {
      if (known.has(name)) continue;
      const full = path.join(config.FILES_DIR, name);
      try {
        const stat = fs.statSync(full);
        if (stat.isFile() && Date.now() - stat.mtimeMs > config.CLEANUP.maxAgeMs) {
          fs.unlinkSync(full);
          removed++;
        }
      } catch {}
    }
  } catch {}

  if (removed > 0) logger.info(`孤儿文件清理: 删除 ${removed} 个`);
  return removed;
}

module.exports = { cleanupOrphanFiles };
