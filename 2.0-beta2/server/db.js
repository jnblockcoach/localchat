// SQLite 初始化、表结构、索引与老库迁移
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const logger = require('./logger');

let db = null;

function initDatabase() {
  fs.mkdirSync(path.dirname(config.DB_PATH), { recursive: true });
  fs.mkdirSync(config.FILES_DIR, { recursive: true });

  db = new DatabaseSync(config.DB_PATH);
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  try {
    db.exec('PRAGMA busy_timeout = 5000');
  } catch {}

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ip TEXT NOT NULL,
      username TEXT NOT NULL,
      is_ai INTEGER DEFAULT 0,
      display_id TEXT,
      created_at DATETIME DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS friends (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      friend_id INTEGER NOT NULL,
      status TEXT CHECK(status IN ('pending','accepted')) DEFAULT 'pending',
      created_at DATETIME DEFAULT (datetime('now')),
      UNIQUE(user_id, friend_id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (friend_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      creator_id INTEGER NOT NULL,
      announcement TEXT DEFAULT '',
      created_at DATETIME DEFAULT (datetime('now')),
      FOREIGN KEY (creator_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS group_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      role TEXT CHECK(role IN ('member','admin')) DEFAULT 'member',
      joined_at DATETIME DEFAULT (datetime('now')),
      UNIQUE(group_id, user_id),
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT CHECK(type IN ('private','group')) NOT NULL,
      sender_id INTEGER NOT NULL,
      receiver_id INTEGER,
      group_id INTEGER,
      content TEXT NOT NULL,
      status TEXT CHECK(status IN ('sent','recalled')) DEFAULT 'sent',
      created_at DATETIME DEFAULT (datetime('now')),
      FOREIGN KEY (sender_id) REFERENCES users(id),
      FOREIGN KEY (receiver_id) REFERENCES users(id),
      FOREIGN KEY (group_id) REFERENCES groups(id)
    );

    CREATE TABLE IF NOT EXISTS blocked_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      blocked_user_id INTEGER NOT NULL,
      created_at DATETIME DEFAULT (datetime('now')),
      UNIQUE(user_id, blocked_user_id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (blocked_user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS files (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      original_name TEXT NOT NULL,
      stored_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size INTEGER NOT NULL,
      uploader_id INTEGER NOT NULL,
      created_at DATETIME DEFAULT (datetime('now')),
      FOREIGN KEY (uploader_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS group_mutes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      group_id INTEGER NOT NULL,
      created_at DATETIME DEFAULT (datetime('now')),
      UNIQUE(user_id, group_id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (group_id) REFERENCES groups(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_peers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ip TEXT NOT NULL UNIQUE,
      status TEXT CHECK(status IN ('pending','accepted')) DEFAULT 'pending',
      token TEXT,
      created_at DATETIME DEFAULT (datetime('now')),
      accepted_at DATETIME
    );

    CREATE INDEX IF NOT EXISTS idx_friends_user ON friends(user_id);
    CREATE INDEX IF NOT EXISTS idx_messages_private ON messages(type, sender_id, receiver_id);
    CREATE INDEX IF NOT EXISTS idx_messages_group ON messages(type, group_id);
    CREATE INDEX IF NOT EXISTS idx_group_members_group ON group_members(group_id);
    CREATE INDEX IF NOT EXISTS idx_group_members_user ON group_members(user_id);
    CREATE INDEX IF NOT EXISTS idx_group_mutes_user ON group_mutes(user_id);
    CREATE INDEX IF NOT EXISTS idx_blocked_users_user ON blocked_users(user_id);
    CREATE INDEX IF NOT EXISTS idx_files_uploader ON files(uploader_id);
  `);

  // 增量补列（老库兼容）
  const alter = (sql) => {
    try {
      db.exec(sql);
    } catch {}
  };
  alter('ALTER TABLE messages ADD COLUMN file_id INTEGER REFERENCES files(id)');
  alter("ALTER TABLE groups ADD COLUMN announcement TEXT DEFAULT ''");
  alter("ALTER TABLE group_members ADD COLUMN role TEXT CHECK(role IN ('member','admin')) DEFAULT 'member'");
  alter('ALTER TABLE users ADD COLUMN is_ai INTEGER DEFAULT 0');
  alter('ALTER TABLE users ADD COLUMN display_id TEXT');

  try {
    db.exec('CREATE INDEX IF NOT EXISTS idx_messages_file ON messages(file_id)');
  } catch {}
  try {
    db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ai_unique ON users(is_ai) WHERE is_ai = 1');
  } catch {}

  migrateUsersTable();
  logger.info(`数据库就绪: ${config.DB_PATH}`);
  return db;
}

// 老库 users.ip 曾为 UNIQUE：重建表，保留数据与新增列
function usersHasUniqueIp() {
  const info = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get();
  if (!info) return false;
  if (info.sql.includes('ip TEXT UNIQUE') || info.sql.includes('ip TEXT NOT NULL UNIQUE')) return true;
  // 兼容 UNIQUE(ip) 表约束产生的 autoindex。
  for (const index of db.prepare("PRAGMA index_list('users')").all()) {
    if (!index.unique) continue;
    const name = String(index.name).replace(/'/g, "''");
    const columns = db.prepare(`PRAGMA index_info('${name}')`).all();
    if (columns.length === 1 && columns[0].name === 'ip') return true;
  }
  return false;
}

function migrateUsersTable() {
  try {
    if (!usersHasUniqueIp()) return;

    logger.info('迁移 users 表: 移除 ip UNIQUE 约束');
    const cols = db.prepare("SELECT name FROM pragma_table_info('users')").all().map((c) => c.name);
    const hasAi = cols.includes('is_ai');
    const hasDisplay = cols.includes('display_id');

    db.exec('PRAGMA foreign_keys = OFF');
    try {
      db.exec('BEGIN TRANSACTION');
      db.exec('DROP TABLE IF EXISTS users_new');
      db.exec(`CREATE TABLE users_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ip TEXT NOT NULL,
        username TEXT NOT NULL,
        is_ai INTEGER DEFAULT 0,
        display_id TEXT,
        created_at DATETIME DEFAULT (datetime('now'))
      )`);
      db.exec(`INSERT INTO users_new (id, ip, username, ${hasAi ? 'is_ai, ' : ''}${hasDisplay ? 'display_id, ' : ''}created_at)
               SELECT id, ip, username, ${hasAi ? 'is_ai, ' : ''}${hasDisplay ? 'display_id, ' : ''}created_at FROM users`);
      db.exec('DROP TABLE users');
      db.exec('ALTER TABLE users_new RENAME TO users');
      db.exec('COMMIT');
    } catch (err) {
      try {
        db.exec('ROLLBACK');
      } catch {}
      throw err;
    } finally {
      db.exec('PRAGMA foreign_keys = ON');
    }

    try {
      db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ai_unique ON users(is_ai) WHERE is_ai = 1');
    } catch {}
    logger.info('users 表迁移完成');
  } catch (err) {
    logger.warn(`users 表迁移跳过: ${err.message}`);
  }
}

function getDb() {
  if (!db) throw new Error('Database not initialized');
  return db;
}

// 事务助手：fn 抛错自动回滚
function tx(fn) {
  const database = getDb();
  database.exec('BEGIN TRANSACTION');
  try {
    const result = fn(database);
    database.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      database.exec('ROLLBACK');
    } catch {}
    throw err;
  }
}

module.exports = { initDatabase, getDb, tx };
