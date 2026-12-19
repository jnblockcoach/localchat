// 启动边界：端口冲突必须快速失败退出，而不是被进程级兜底吞掉后挂起。
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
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
    if (Date.now() > deadline) throw new Error('测试服务器启动超时');
    await sleep(100);
  }
}

function spawnServer(port, dataDir) {
  return spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), LOCALCHAT_DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

test('startup · 端口冲突时退出码非 0 且不挂起', async () => {
  const port = await freePort();
  const dir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'localchat-b2-start-'));
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'localchat-b2-start-'));
  const first = spawnServer(port, dir1);
  let firstLog = '';
  first.stdout.on('data', (d) => (firstLog += d.toString()));
  first.stderr.on('data', (d) => (firstLog += d.toString()));

  let second = null;
  try {
    await waitHealth(port);
    second = spawnServer(port, dir2);
    let log = '';
    second.stdout.on('data', (d) => (log += d.toString()));
    second.stderr.on('data', (d) => (log += d.toString()));

    const exited = await Promise.race([
      new Promise((resolve) => second.on('exit', (code, signal) => resolve({ code, signal }))),
      sleep(5000).then(() => ({ timeout: true })),
    ]);
    assert.ok(!exited.timeout, `端口冲突时进程不应挂起；日志: ${log || firstLog}`);
    assert.notEqual(exited.code, 0, `端口冲突应非 0 退出；日志: ${log}`);
    assert.match(log, /EADDRINUSE|服务器监听失败/);
  } finally {
    if (first) first.kill('SIGKILL');
    if (second) second.kill('SIGKILL');
    for (const dir of [dir1, dir2]) {
      try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
    }
  }
});
