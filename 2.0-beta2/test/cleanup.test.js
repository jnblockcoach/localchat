// 孤儿文件清理 + 撤回边界
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'localchat20-clean-'));
process.env.LOCALCHAT_DATA_DIR = TMP;

const config = require('../server/config');
const { initDatabase, getDb } = require('../server/db');
const { cleanupOrphanFiles } = require('../server/cleanup');
const Messages = require('../server/models/messages');
const Users = require('../server/models/users');

test.before(() => initDatabase());
test.after(() => {
  try {
    fs.rmSync(TMP, { recursive: true, force: true });
  } catch {}
});

test('cleanup · 过期未引用删除、被引用/未过期保留、磁盘孤儿删除', () => {
  const db = getDb();
  const old = new Date(Date.now() - config.CLEANUP.maxAgeMs - 86400000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');
  const user = Users.create('127.0.0.1', 'clean-user');

  fs.writeFileSync(path.join(config.FILES_DIR, 'old.txt'), 'x');
  db.prepare(
    "INSERT INTO files (original_name, stored_name, mime_type, size, uploader_id, created_at) VALUES ('old.txt','old.txt','text/plain',1,?,?)"
  ).run(user.id, old);

  fs.writeFileSync(path.join(config.FILES_DIR, 'used.txt'), 'y');
  const usedId = db
    .prepare(
      "INSERT INTO files (original_name, stored_name, mime_type, size, uploader_id, created_at) VALUES ('used.txt','used.txt','text/plain',1,?,?)"
    )
    .run(user.id, old).lastInsertRowid;
  db.prepare(
    "INSERT INTO messages (type, sender_id, receiver_id, content, file_id, created_at) VALUES ('private', ?, ?, 'used.txt', ?, ?)"
  ).run(user.id, user.id, usedId, old);

  const diskOrphan = path.join(config.FILES_DIR, 'disk-orphan.txt');
  fs.writeFileSync(diskOrphan, 'z');
  const past = new Date(Date.now() - config.CLEANUP.maxAgeMs - 86400000);
  fs.utimesSync(diskOrphan, past, past);

  const removed = cleanupOrphanFiles();
  assert.ok(removed >= 2, `应至少清理 2 个，实际 ${removed}`);
  assert.ok(!fs.existsSync(path.join(config.FILES_DIR, 'old.txt')));
  assert.ok(fs.existsSync(path.join(config.FILES_DIR, 'used.txt')));
  assert.ok(!fs.existsSync(diskOrphan));
});

test('messages · created_at 异常或重复撤回被拒绝', () => {
  const db = getDb();
  const user = Users.create('127.0.0.1', 'recall-user');
  const badId = db
    .prepare(
      "INSERT INTO messages (type, sender_id, receiver_id, content, created_at) VALUES ('private', ?, ?, 'x', 'not-a-date')"
    )
    .run(user.id, user.id).lastInsertRowid;
  assert.equal(Messages.recall(Number(badId), user.id), null);

  const okId = db
    .prepare("INSERT INTO messages (type, sender_id, receiver_id, content) VALUES ('private', ?, ?, 'x')")
    .run(user.id, user.id).lastInsertRowid;
  assert.ok(Messages.recall(Number(okId), user.id));
  assert.equal(Messages.recall(Number(okId), user.id), null);
});
