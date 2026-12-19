// 老库迁移：1.x 的 users.ip UNIQUE 必须被移除，且数据保留。
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function waitHealth(port, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/health`);
      if (res.ok) return;
    } catch {}
    if (Date.now() > deadline) throw new Error('迁移测试服务器启动超时');
    await sleep(100);
  }
}

test('migration · 移除 users.ip UNIQUE 并保留老数据', async () => {
  const port = await freePort();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localchat-b2-migrate-'));
  const dbPath = path.join(dir, 'chat.db');
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ip TEXT NOT NULL UNIQUE,
      username TEXT NOT NULL,
      created_at DATETIME DEFAULT (datetime('now'))
    );
  `);
  db.prepare("INSERT INTO users (ip, username) VALUES ('127.0.0.1', 'old-user')").run();
  db.close();

  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), LOCALCHAT_DATA_DIR: dir },
    stdio: 'ignore',
  });
  try {
    await waitHealth(port);
    const created = await fetch(`http://127.0.0.1:${port}/api/users/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'same-ip-new' }),
    });
    assert.equal(created.status, 200);
    const accounts = await (await fetch(`http://127.0.0.1:${port}/api/users/by-ip`)).json();
    assert.ok(accounts.some((u) => u.username === 'old-user'));
    assert.ok(accounts.some((u) => u.username === 'same-ip-new'));

    const migrated = new DatabaseSync(dbPath);
    try {
      const sql = migrated.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='users'").get().sql;
      assert.ok(!/ip\s+TEXT\s+NOT\s+NULL\s+UNIQUE/i.test(sql));
      const count = migrated.prepare("SELECT COUNT(*) AS c FROM users WHERE ip = '127.0.0.1'").get().c;
      assert.equal(Number(count), 2);
    } finally {
      migrated.close();
    }
  } finally {
    child.kill('SIGKILL');
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});
