// 便携版端到端测试：真实服务器 + 管道输入驱动
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PORT = 3297;
const BASE = `http://127.0.0.1:${PORT}`;
const J = { 'Content-Type': 'application/json' };
const ROOT = path.join(__dirname, '..');

// 隔离便携版配置，避免读取/写入真实 ~/.localchat-portable
process.env.LOCALCHAT_PORTABLE_CONFIG = path.join(os.tmpdir(), `localchat20-portable-contract-${process.pid}.json`);

let server = null;
let tmpDir = null;
let configPath = null;
let alice = null;
let bob = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function register(username) {
  const res = await fetch(BASE + '/api/users/register', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ username }),
  });
  return (await res.json()).user;
}

async function waitReady() {
  const deadline = Date.now() + 8000;
  for (;;) {
    const ok = await fetch(BASE + '/api/health').then((r) => r.ok).catch(() => false);
    if (ok) return;
    if (Date.now() > deadline) throw new Error('便携版测试服务器启动超时');
    await sleep(100);
  }
}

test.before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localchat20-portable-'));
  configPath = path.join(tmpDir, 'portable-config.json');
  server = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), LOCALCHAT_DATA_DIR: tmpDir },
    stdio: 'ignore',
  });
  await waitReady();
  alice = await register('p-alice');
  bob = await register('p-bob');
  await fetch(BASE + '/api/friends/add', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ userId: alice.id, friendId: bob.id }),
  });
  await fetch(BASE + '/api/friends/accept', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ userId: bob.id, friendId: alice.id }),
  });
});

test.after(() => {
  if (server) server.kill('SIGKILL');
  if (tmpDir) {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
});

test('portable · parseArgs 支持 TLS/URL', () => {
  const { parseArgs } = require('../portable');
  assert.deepEqual(parseArgs(['--server', 'https://10.0.0.9:3443']), { server: '10.0.0.9', port: 3443, tls: true });
  assert.deepEqual(parseArgs(['--server', '10.0.0.9', '--port', '3443', '--tls']), {
    server: '10.0.0.9',
    port: 3443,
    tls: true,
  });
  assert.deepEqual(parseArgs(['--server', '2001:db8::1']), {
    server: '2001:db8::1',
    port: 3000,
    tls: false,
  });
  assert.deepEqual(parseArgs(['--server', '[::1]:3443', '--tls']), {
    server: '::1',
    port: 3443,
    tls: true,
  });
  assert.equal(parseArgs([]).tls, false);
});

test('portable · 控制字符清洗', () => {
  const { stripControls } = require('../portable');
  assert.equal(stripControls('a\u001b[31mb'), 'a[31mb');
  assert.equal(stripControls('a\rb'), 'ab');
  assert.equal(stripControls('a\u009bb'), 'ab');
  assert.equal(stripControls(null), '');
});

test('portable · 登录/好友列表/对话收发/退出', async () => {
  const child = spawn(
    process.execPath,
    ['portable/index.js', '--server', `127.0.0.1:${PORT}`],
    {
      cwd: ROOT,
      env: { ...process.env, LOCALCHAT_PORTABLE_CONFIG: configPath },
      stdio: ['pipe', 'pipe', 'pipe'],
    }
  );

  let out = '';
  let err = '';
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  child.stdout.on('data', (d) => (out += d.toString()));
  child.stderr.on('data', (d) => (err += d.toString()));

  const waitFor = (needle, timeout = 8000) =>
    new Promise((resolve, reject) => {
      const start = Date.now();
      const timer = setInterval(() => {
        if (out.includes(needle)) {
          clearInterval(timer);
          resolve();
        } else if (Date.now() - start > timeout) {
          clearInterval(timer);
          reject(new Error(`等待 "${needle}" 超时\n--- stdout ---\n${out}\n--- stderr ---\n${err}`));
        }
      }, 50);
    });

  const send = async (line) => {
    child.stdin.write(line + '\n');
    await sleep(250);
  };

  try {
    await waitFor('请选择:');
    await send('2');
    await waitFor('输入ID:');
    await send(String(alice.id));
    await waitFor('已登录');

    await send('/list');
    await waitFor('好友列表');
    assert.ok(out.includes(`#${bob.id}`), '好友列表应包含 bob');

    await send(`/msg ${bob.id}`);
    await waitFor(`与 #${bob.id} 的对话`);

    await send('hello from portable');
    await waitFor('你: hello from portable');

    await send('/back');
    await waitFor('已退出对话');

    await send('/quit');
    const code = await Promise.race([exited, sleep(5000).then(() => 'timeout')]);
    assert.equal(code, 0, `便携版未正常退出\n--- stdout ---\n${out}\n--- stderr ---\n${err}`);
    assert.match(out, /再见/);
    assert.equal(err.trim(), '');
  } finally {
    try {
      child.kill('SIGKILL');
    } catch {}
  }
});
