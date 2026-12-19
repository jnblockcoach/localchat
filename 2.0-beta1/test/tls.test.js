// 可选 TLS：HTTPS API + HSTS + WSS 认证（使用 openssl 生成临时自签证书）
const test = require('node:test');
const assert = require('node:assert');
const { spawn, execFileSync } = require('node:child_process');
const https = require('node:https');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');

const PORT = 3296;
const ROOT = path.join(__dirname, '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localchat20-tls-'));
const certPath = path.join(tmpDir, 'cert.pem');
const keyPath = path.join(tmpDir, 'key.pem');
const dataDir = path.join(tmpDir, 'data');

let tlsAvailable = true;
try {
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', keyPath, '-out', certPath, '-days', '2', '-subj', '/CN=localhost'],
    { stdio: 'ignore' }
  );
} catch {
  tlsAvailable = false;
}

let child = null;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function request(method, pathname, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = https.request(
      {
        host: '127.0.0.1',
        port: PORT,
        path: pathname,
        method,
        rejectUnauthorized: false,
        headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch {}
          resolve({ status: res.statusCode, headers: res.headers, json, raw });
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

function waitFor(events, type, timeout = 2000) {
  return new Promise((resolve) => {
    const start = Date.now();
    const timer = setInterval(() => {
      const hit = events.find((e) => e.type === type);
      if (hit) {
        clearInterval(timer);
        resolve(hit);
      } else if (Date.now() - start > timeout) {
        clearInterval(timer);
        resolve(null);
      }
    }, 50);
  });
}

test.before(async () => {
  if (!tlsAvailable) return;
  child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      LOCALCHAT_DATA_DIR: dataDir,
      LOCALCHAT_TLS_CERT: certPath,
      LOCALCHAT_TLS_KEY: keyPath,
    },
    stdio: 'ignore',
  });
  const deadline = Date.now() + 8000;
  for (;;) {
    try {
      const res = await request('GET', '/api/users/online');
      if (res.status === 200) return;
    } catch {}
    if (Date.now() > deadline) throw new Error('TLS 测试服务器启动超时');
    await sleep(100);
  }
});

test.after(() => {
  if (child) child.kill('SIGKILL');
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {}
});

test('tls · HTTPS API + HSTS + WSS 认证', { skip: !tlsAvailable }, async () => {
  const online = await request('GET', '/api/users/online');
  assert.equal(online.status, 200);
  assert.equal(online.headers['strict-transport-security'], 'max-age=31536000');

  const registered = await request('POST', '/api/users/register', { username: 'tls-user' });
  assert.equal(registered.status, 200);
  const userId = registered.json.user.id;

  const login = await request('POST', '/api/users/login', { id: userId });
  assert.equal(login.status, 200);

  const ws = new WebSocket(`wss://127.0.0.1:${PORT}`, { rejectUnauthorized: false });
  const events = [];
  ws.on('message', (raw) => {
    try {
      events.push(JSON.parse(raw.toString()));
    } catch {}
  });
  await new Promise((resolve, reject) => {
    ws.on('open', resolve);
    ws.on('error', reject);
  });
  ws.send(JSON.stringify({ type: 'auth', userId }));
  const authenticated = await waitFor(events, 'authenticated');
  assert.ok(authenticated, 'WSS 认证应成功');
  ws.close();
});
