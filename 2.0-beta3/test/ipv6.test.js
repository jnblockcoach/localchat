// IPv6：默认未指定 HOST 时应双栈监听，客户端可用 [::1] 访问。
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const net = require('node:net');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function bindable(address) {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.on('error', () => resolve(false));
    server.listen(0, address, () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

async function freePort() {
  const port = await bindable('127.0.0.1');
  assert.ok(port, '无法获取空闲端口');
  return port;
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

test('ipv6 · 默认双栈监听并可通过 [::1] 访问', async (t) => {
  const ipv6Port = await bindable('::1');
  if (!ipv6Port) {
    t.skip('当前环境无 IPv6 loopback');
    return;
  }
  const port = await freePort();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'localchat-b2-ipv6-'));
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), LOCALCHAT_DATA_DIR: dir },
    stdio: 'ignore',
  });
  try {
    await waitHealth(port);
    const res = await fetch(`http://[::1]:${port}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.ok, true);
  } finally {
    child.kill('SIGKILL');
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
});
