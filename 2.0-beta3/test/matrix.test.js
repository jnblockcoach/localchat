// 全接口 × 字段 × 类型矩阵门禁：任何坏类型都不得产生 5xx，进程必须存活。
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');

const PORT = 3298;
const HOST = '127.0.0.1';
const BASE = `http://${HOST}:${PORT}`;
const J = { 'Content-Type': 'application/json' };
const BAD_ID = [{}, [], true, 1.5, '1abc', '9'.repeat(16), -1, 0];
const BAD_STRING = [{}, [], true, 123, 'x'.repeat(300)];
const BAD_IP = [{}, [], true, 123, ''];
const BAD_OPTIONAL_STRING = [{}, [], true, 123];

let child = null;
let tmpDir = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = () => fetch(BASE + '/api/health').then((r) => r.ok).catch(() => false);

function requestAs(localAddress, method, urlPath, body) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? null : JSON.stringify(body);
    const req = http.request(
      {
        host: HOST,
        port: PORT,
        localAddress,
        path: urlPath,
        method,
        headers: data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {},
      },
      (res) => {
        res.resume();
        res.on('end', () => resolve(res.statusCode));
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function register(username) {
  const res = await fetch(BASE + '/api/users/register', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ username }),
  });
  return (await res.json()).user;
}

async function makeFriends(a, b) {
  await fetch(BASE + '/api/friends/add', { method: 'POST', headers: J, body: JSON.stringify({ userId: a, friendId: b }) });
  await fetch(BASE + '/api/friends/accept', { method: 'POST', headers: J, body: JSON.stringify({ userId: b, friendId: a }) });
}

function withField(base, field, value) {
  return { ...base, [field]: value };
}

test.before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localchat20-matrix-'));
  child = spawn(process.execPath, ['server/index.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), LOCALCHAT_DATA_DIR: tmpDir },
    stdio: 'ignore',
  });
  const deadline = Date.now() + 8000;
  for (;;) {
    if (await alive()) break;
    if (Date.now() > deadline) throw new Error('矩阵测试服务器启动超时');
    await sleep(100);
  }
});

test.after(() => {
  if (child) child.kill('SIGKILL');
  if (tmpDir) {
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  }
});

test('matrix · 写接口字段类型矩阵（对象/数组/布尔/浮点/垃圾字符串/极值）', async () => {
  const alice = await register('m-alice');
  const bob = await register('m-bob');
  await makeFriends(alice.id, bob.id);
  const group = await (
    await fetch(BASE + '/api/groups/create', {
      method: 'POST',
      headers: J,
      body: JSON.stringify({ name: 'matrix', creatorId: alice.id, memberIds: [bob.id] }),
    })
  ).json();
  const gid = group.group.id;

  const endpoints = [
    { method: 'POST', url: '/api/users/register', base: { username: 'ok' }, fields: { username: BAD_STRING } },
    { method: 'POST', url: '/api/users/login', base: { id: alice.id }, fields: { id: BAD_ID } },
    { method: 'PUT', url: '/api/users/update', base: { id: alice.id, username: 'ok' }, fields: { id: BAD_ID, username: BAD_STRING } },
    { method: 'POST', url: '/api/friends/add', base: { userId: alice.id, friendId: bob.id }, fields: { userId: BAD_ID, friendId: BAD_ID } },
    { method: 'POST', url: '/api/friends/accept', base: { userId: alice.id, friendId: bob.id }, fields: { userId: BAD_ID, friendId: BAD_ID } },
    { method: 'POST', url: '/api/friends/reject', base: { userId: alice.id, friendId: bob.id }, fields: { userId: BAD_ID, friendId: BAD_ID } },
    { method: 'DELETE', url: '/api/friends', base: { userId: alice.id, friendId: bob.id }, fields: { userId: BAD_ID, friendId: BAD_ID } },
    { method: 'POST', url: '/api/groups/create', base: { name: 'g', creatorId: alice.id, memberIds: [bob.id] }, fields: { name: BAD_STRING, creatorId: BAD_ID, memberIds: [{}, true, 'abc', [{}], [1.5], [0], new Array(201).fill(1)] } },
    { method: 'POST', url: '/api/groups/add-member', base: { groupId: gid, userId: bob.id, opUserId: alice.id }, fields: { groupId: BAD_ID, userId: BAD_ID, opUserId: BAD_ID } },
    { method: 'POST', url: '/api/groups/remove-member', base: { groupId: gid, userId: bob.id, opUserId: alice.id }, fields: { groupId: BAD_ID, userId: BAD_ID, opUserId: BAD_ID } },
    { method: 'POST', url: '/api/groups/announcement', base: { groupId: gid, userId: alice.id, announcement: 'ok' }, fields: { groupId: BAD_ID, userId: BAD_ID, announcement: BAD_OPTIONAL_STRING } },
    { method: 'POST', url: '/api/groups/transfer-admin', base: { groupId: gid, fromUserId: alice.id, toUserId: bob.id }, fields: { groupId: BAD_ID, fromUserId: BAD_ID, toUserId: BAD_ID } },
    { method: 'POST', url: '/api/groups/toggle-mute', base: { userId: alice.id, groupId: gid }, fields: { userId: BAD_ID, groupId: BAD_ID } },
    { method: 'POST', url: '/api/messages/recall', base: { messageId: 1, userId: alice.id }, fields: { messageId: BAD_ID, userId: BAD_ID } },
    { method: 'POST', url: '/api/block/block', base: { userId: alice.id, blockedUserId: bob.id }, fields: { userId: BAD_ID, blockedUserId: BAD_ID } },
    { method: 'POST', url: '/api/block/unblock', base: { userId: alice.id, blockedUserId: bob.id }, fields: { userId: BAD_ID, blockedUserId: BAD_ID } },
    { method: 'POST', url: '/api/ai/interconnect', base: { targetIp: 'not-an-ip' }, fields: { targetIp: BAD_IP, token: BAD_OPTIONAL_STRING } },
    { method: 'POST', url: '/api/ai/interconnect/accept', base: { targetIp: 'not-an-ip', userId: alice.id }, fields: { targetIp: BAD_IP, userId: BAD_ID } },
    { method: 'POST', url: '/api/ai/interconnect/reject', base: { targetIp: 'not-an-ip', userId: alice.id }, fields: { targetIp: BAD_IP, userId: BAD_ID } },
    { method: 'POST', url: '/api/ai/interconnect/disconnect', base: { targetIp: 'not-an-ip', userId: alice.id }, fields: { targetIp: BAD_IP, userId: BAD_ID } },
  ];

  let ipIndex = 0;
  for (const endpoint of endpoints) {
    for (const [field, values] of Object.entries(endpoint.fields)) {
      for (const value of values) {
        // 轮换来源 IP，避免触发全局/路由限流掩盖校验结果；本机端点（AI）固定 127.0.0.1
        const sourceIp = endpoint.url.startsWith('/api/ai/') ? '127.0.0.1' : `127.0.0.${20 + (ipIndex++ % 10)}`;
        const status = await requestAs(sourceIp, endpoint.method, endpoint.url, withField(endpoint.base, field, value));
        assert.ok(
          status >= 400 && status < 500,
          `${endpoint.method} ${endpoint.url} field=${field} value=${JSON.stringify(value)} 应 4xx，实际 ${status}`
        );
      }
    }
  }

  // 删除群：非法 query userId 应 400（保留群供其他用例）
  assert.equal(await requestAs('127.0.0.1', 'DELETE', `/api/groups/${gid}?userId=1abc`), 400);

  // 畸形 JSON
  const badJson = await requestAs('127.0.0.1', 'POST', '/api/users/register', undefined);
  assert.ok(badJson < 500);
  const badRaw = await fetch(BASE + '/api/users/register', { method: 'POST', headers: J, body: '{"x":' });
  assert.equal(badRaw.status, 400);

  assert.ok(await alive(), '矩阵后服务器应存活');
});

test('matrix · 读接口 query/path 类型矩阵', async () => {
  const alice = await register('r-alice');
  const cases = [
    ['/api/friends?userId=1abc', 400],
    ['/api/friends/pending?userId={}', 400],
    ['/api/block?userId=-1', 400],
    ['/api/groups?userId=0', 400],
    [`/api/groups/1abc?userId=${alice.id}`, 400],
    [`/api/groups/9${'9'.repeat(20)}?userId=${alice.id}`, 400],
    [`/api/groups/${alice.id}/members?userId[]=1`, 400],
    [`/api/groups/${alice.id}/muted?userId=1.5`, 400],
    [`/api/messages/private/1abc/2?userId=${alice.id}`, 400],
    [`/api/messages/private/${alice.id}/${alice.id}?limit=abc&userId=${alice.id}`, 400],
    [`/api/messages/private/${alice.id}/${alice.id}?limit=0&userId=${alice.id}`, 400],
    [`/api/messages/private/${alice.id}/${alice.id}?offset=-1&userId=${alice.id}`, 400],
    [`/api/messages/private/${alice.id}/${alice.id}?offset=999999999999999999999999&userId=${alice.id}`, 400],
    [`/api/messages/private/${alice.id}/${alice.id}?limit[]=1&userId=${alice.id}`, 400],
    [`/api/messages/group/1abc?userId=${alice.id}`, 400],
    [`/api/files/abc/info?userId=${alice.id}`, 400],
    ['/api/files/1/download?userId=1abc', 400],
    ['/api/files/1/preview?userId=[]', 400],
    ['/api/users/me?id=1abc', 400],
    ['/api/users/search?q=a&q=b', 400],
    ['/api/users/search?q[]=a', 400],
    ['/api/ai/status?userId[x]=1', 400],
    ['/api/ai/peers?userId={}', 400],
    [`/api/ai/workspace?file=..%2F..%2Fetc%2Fpasswd&userId=${alice.id}`, 403],
  ];
  let ipIndex = 0;
  for (const [url, expected] of cases) {
    const status = await requestAs(`127.0.0.${20 + (ipIndex++ % 10)}`, 'GET', url);
    assert.ok(status >= 400 && status < 500, `GET ${url} 应 4xx，实际 ${status}`);
    if (expected === 403) assert.equal(status, 403, `GET ${url} 期望 403`);
  }
  assert.ok(await alive());
});

test('matrix · WS 每种消息字段类型矩阵 + 非对象帧', async () => {
  const alice = await register('w-alice');
  const bob = await register('w-bob');
  await makeFriends(alice.id, bob.id);

  const authWs = await new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${HOST}:${PORT}`);
    ws.on('error', reject);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', userId: alice.id })));
    setTimeout(() => resolve(ws), 300);
  });

  const cases = [
    { type: 'private_msg', receiverId: {}, content: 'x' },
    { type: 'private_msg', receiverId: bob.id, content: {} },
    { type: 'private_msg', receiverId: bob.id, content: 'x'.repeat(4001) },
    { type: 'group_msg', groupId: [], content: 'x' },
    { type: 'group_msg', groupId: 1, content: true },
    { type: 'file_msg', receiverId: {}, fileId: 1 },
    { type: 'file_msg', receiverId: bob.id, fileId: {} },
    { type: 'file_msg', receiverId: bob.id, groupId: 1, fileId: 1 },
    { type: 'recall', messageId: {} },
    { type: 'recall', messageId: [] },
    { type: 'auth', userId: {} },
    { type: 'unknown', foo: 1 },
  ];
  for (const payload of cases) {
    authWs.send(JSON.stringify(payload));
    await sleep(80);
    assert.ok(await alive(), `WS ${payload.type} 坏字段后服务器应存活`);
  }

  for (const raw of ['null', '123', '"s"', 'true', '[1,2]', '{}']) {
    authWs.send(raw);
    await sleep(80);
    assert.ok(await alive(), `WS 非对象 ${raw} 后服务器应存活`);
  }

  // 超大帧
  authWs.send('x'.repeat(2 * 1024 * 1024));
  await sleep(300);
  assert.ok(await alive(), '超大帧后服务器应存活');
  try {
    authWs.close();
  } catch {}
});

test('matrix · 服务器日志无 5xx/ERROR', () => {
  const logFile = path.join(tmpDir, 'logs');
  if (!fs.existsSync(logFile)) return;
  const files = fs.readdirSync(logFile).filter((f) => f.endsWith('.log'));
  for (const file of files) {
    const text = fs.readFileSync(path.join(logFile, file), 'utf8');
    const errors = text.split('\n').filter((line) => line.includes('[ERROR]'));
    assert.equal(errors.length, 0, `日志不应有 ERROR: ${errors.slice(0, 3).join(' | ')}`);
  }
});
