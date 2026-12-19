// 2.0 集成测试：真实服务器 + HTTP/WS 全链路 + 校验矩阵 + 崩溃存活断言
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const WebSocket = require('ws');
const { DatabaseSync } = require('node:sqlite');

const PORT = 3299;
const HOST = '127.0.0.1';
const BASE = `http://${HOST}:${PORT}`;
const J = { 'Content-Type': 'application/json' };

let child = null;
let tmpDir = null;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
        let raw = '';
        res.on('data', (c) => (raw += c));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(raw);
          } catch {}
          resolve({ status: res.statusCode, json, raw });
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

async function api(urlPath, options = {}) {
  const res = await fetch(BASE + urlPath, options);
  let json = null;
  let raw = '';
  try {
    raw = await res.text();
    json = JSON.parse(raw);
  } catch {}
  return { status: res.status, json, raw };
}

async function register(username) {
  const r = await api('/api/users/register', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ username }),
  });
  assert.ok(r.json && r.json.user, `注册失败: ${r.raw}`);
  return r.json.user;
}

async function registerAs(localAddress, username) {
  const r = await requestAs(localAddress, 'POST', '/api/users/register', { username });
  assert.ok(r.json && r.json.user, `注册失败(${localAddress}): ${r.raw}`);
  return r.json.user;
}

async function makeFriends(aId, bId) {
  await api('/api/friends/add', { method: 'POST', headers: J, body: JSON.stringify({ userId: aId, friendId: bId }) });
  await api('/api/friends/accept', { method: 'POST', headers: J, body: JSON.stringify({ userId: bId, friendId: aId }) });
}

function wsAuth(userId) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${HOST}:${PORT}`);
    const events = [];
    ws.on('message', (raw) => {
      try {
        events.push(JSON.parse(raw.toString()));
      } catch {}
    });
    ws.on('error', reject);
    ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', userId })));
    setTimeout(() => resolve({ ws, events }), 400);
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

const isAlive = () => fetch(BASE + '/api/health').then((r) => r.ok).catch(() => false);

test.before(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'localchat20-test-'));
  child = spawn(process.execPath, ['server/index.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, PORT: String(PORT), LOCALCHAT_DATA_DIR: tmpDir },
    stdio: 'ignore',
  });
  const deadline = Date.now() + 8000;
  for (;;) {
    if (await isAlive()) break;
    if (Date.now() > deadline) throw new Error('测试服务器启动超时');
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

test('账号 · 注册/登录/IP 校验', async () => {
  const alice = await register('alice');
  const bob = await register('bob');
  const carol = await register('carol');
  const dave = await registerAs('127.0.0.2', 'dave');
  assert.ok(alice.id && bob.id && carol.id && dave.id);
  assert.equal(alice.ip, '127.0.0.1');

  const local = await api('/api/users/login', { method: 'POST', headers: J, body: JSON.stringify({ id: alice.id }) });
  assert.equal(local.status, 200);
  assert.equal(local.json.user.id, alice.id);

  const foreign = await requestAs('127.0.0.3', 'POST', '/api/users/login', { id: dave.id });
  assert.equal(foreign.status, 403);

  const owner = await requestAs('127.0.0.2', 'POST', '/api/users/login', { id: dave.id });
  assert.equal(owner.status, 200);
});

test('好友 · 请求/接受/列表/删除/重复添加', async () => {
  const alice = (await api('/api/users/search?q=alice')).json[0];
  const bob = (await api('/api/users/search?q=bob')).json[0];
  await makeFriends(alice.id, bob.id);
  const list = await api(`/api/friends?userId=${alice.id}`);
  assert.ok(Array.isArray(list.json) && list.json.some((f) => f.id === bob.id));

  const del = await api('/api/friends', {
    method: 'DELETE',
    headers: J,
    body: JSON.stringify({ userId: alice.id, friendId: bob.id }),
  });
  assert.equal(del.status, 200);
  assert.equal((await api(`/api/friends?userId=${alice.id}`)).json.length, 0);

  // 恢复好友关系供后续用例使用
  await makeFriends(alice.id, bob.id);
  const dup = await api('/api/friends/add', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ userId: alice.id, friendId: bob.id }),
  });
  assert.equal(dup.status, 400);
});

test('私聊 · 实时送达/非好友/拉黑双向', async () => {
  const alice = (await api('/api/users/search?q=alice')).json[0];
  const bob = (await api('/api/users/search?q=bob')).json[0];
  const carol = (await api('/api/users/search?q=carol')).json[0];

  const aWs = await wsAuth(alice.id);
  const bWs = await wsAuth(bob.id);
  assert.ok(aWs.events.some((e) => e.type === 'authenticated'));

  aWs.ws.send(JSON.stringify({ type: 'private_msg', receiverId: bob.id, content: 'hello bob' }));
  const got = await waitFor(bWs.events, 'new_private_msg');
  assert.ok(got && got.message.content === 'hello bob');

  aWs.events.length = 0;
  aWs.ws.send(JSON.stringify({ type: 'private_msg', receiverId: carol.id, content: 'hi' }));
  assert.match((await waitFor(aWs.events, 'error')).message, /还不是好友/);

  await api('/api/block/block', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ userId: alice.id, blockedUserId: bob.id }),
  });
  bWs.events.length = 0;
  bWs.ws.send(JSON.stringify({ type: 'private_msg', receiverId: alice.id, content: 'x' }));
  assert.match((await waitFor(bWs.events, 'error')).message, /对方已将你拉黑/);

  aWs.events.length = 0;
  aWs.ws.send(JSON.stringify({ type: 'private_msg', receiverId: bob.id, content: 'x' }));
  assert.match((await waitFor(aWs.events, 'error')).message, /你已拉黑对方/);
  await api('/api/block/unblock', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ userId: alice.id, blockedUserId: bob.id }),
  });

  aWs.ws.close();
  bWs.ws.close();
});

test('群聊 · 创建/消息/@/成员通知/解散', async () => {
  const alice = (await api('/api/users/search?q=alice')).json[0];
  const bob = (await api('/api/users/search?q=bob')).json[0];
  const carol = (await api('/api/users/search?q=carol')).json[0];

  const created = await api('/api/groups/create', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ name: '测试群', creatorId: alice.id, memberIds: [bob.id] }),
  });
  assert.equal(created.status, 200);
  const groupId = created.json.group.id;

  const aWs = await wsAuth(alice.id);
  const bWs = await wsAuth(bob.id);
  await sleep(150);
  bWs.events.length = 0;
  aWs.ws.send(JSON.stringify({ type: 'group_msg', groupId, content: '@bob 你好' }));
  assert.ok(await waitFor(bWs.events, 'new_group_msg'));
  assert.ok(await waitFor(bWs.events, 'mention'));

  const nonMember = await api(`/api/groups/${groupId}?userId=${carol.id}`);
  assert.equal(nonMember.status, 403);

  bWs.events.length = 0;
  await api('/api/groups/remove-member', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ groupId, userId: bob.id, opUserId: alice.id }),
  });
  assert.ok(await waitFor(bWs.events, 'group_removed'));

  await api('/api/groups/add-member', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ groupId, userId: bob.id, opUserId: alice.id }),
  });
  assert.ok(await waitFor(bWs.events, 'group_added'));

  bWs.events.length = 0;
  await api(`/api/groups/${groupId}?userId=${alice.id}`, { method: 'DELETE' });
  assert.ok(await waitFor(bWs.events, 'group_deleted'));

  aWs.ws.close();
  bWs.ws.close();
});

test('消息 · 撤回/重复撤回/超长/分页边界', async () => {
  const alice = (await api('/api/users/search?q=alice')).json[0];
  const bob = (await api('/api/users/search?q=bob')).json[0];
  const aWs = await wsAuth(alice.id);
  const bWs = await wsAuth(bob.id);
  await sleep(150);

  aWs.ws.send(JSON.stringify({ type: 'private_msg', receiverId: bob.id, content: 'to-recall' }));
  const sent = await waitFor(aWs.events, 'new_private_msg');
  bWs.events.length = 0;
  aWs.ws.send(JSON.stringify({ type: 'recall', messageId: sent.message.id }));
  assert.ok(await waitFor(bWs.events, 'msg_recalled'));

  aWs.events.length = 0;
  aWs.ws.send(JSON.stringify({ type: 'recall', messageId: sent.message.id }));
  assert.match((await waitFor(aWs.events, 'error')).message, /撤回失败/);

  aWs.events.length = 0;
  aWs.ws.send(JSON.stringify({ type: 'private_msg', receiverId: bob.id, content: 'x'.repeat(4001) }));
  assert.match((await waitFor(aWs.events, 'error')).message, /参数不合法/);

  const neg = await api(`/api/messages/private/${alice.id}/${bob.id}?limit=-1&userId=${alice.id}`);
  assert.equal(neg.status, 400);
  const tooBig = await api(`/api/messages/private/${alice.id}/${bob.id}?limit=1000&userId=${alice.id}`);
  assert.equal(tooBig.status, 400);
  const ok = await api(`/api/messages/private/${alice.id}/${bob.id}?limit=10&userId=${alice.id}`);
  assert.equal(ok.status, 200);
  assert.ok(Array.isArray(ok.json));

  aWs.ws.close();
  bWs.ws.close();
});

test('文件 · 上传/下载/预览/元数据/越权', async () => {
  const alice = (await api('/api/users/search?q=alice')).json[0];
  const bob = (await api('/api/users/search?q=bob')).json[0];
  const carol = (await api('/api/users/search?q=carol')).json[0];

  const form = new FormData();
  form.append('file', new Blob(['secret']), 'secret.txt');
  form.append('uploaderId', String(alice.id));
  const up = await api(`/api/files/upload?uploaderId=${alice.id}`, { method: 'POST', body: form });
  assert.equal(up.status, 200);
  const fileId = up.json.file.id;
  assert.ok(!('stored_name' in up.json.file));

  assert.equal((await fetch(`${BASE}/api/files/${fileId}/download?userId=${alice.id}`)).status, 200);
  assert.equal((await fetch(`${BASE}/api/files/${fileId}/download?userId=${carol.id}`)).status, 403);
  const info = await api(`/api/files/${fileId}/info?userId=${alice.id}`);
  assert.equal(info.status, 200);
  assert.ok(!('stored_name' in info.json));

  const audio = new FormData();
  audio.append('file', new Blob(['ID3']), 'song.mp3');
  audio.append('uploaderId', String(alice.id));
  const up2 = await api(`/api/files/upload?uploaderId=${alice.id}`, { method: 'POST', body: audio });
  const preview = await fetch(`${BASE}/api/files/${up2.json.file.id}/preview?userId=${alice.id}`);
  assert.equal(preview.status, 200);
  assert.match(preview.headers.get('content-type') || '', /audio|mpeg/);

  // 只允许发送自己上传的文件
  const bobForm = new FormData();
  bobForm.append('file', new Blob(['bob-file']), 'bob.txt');
  bobForm.append('uploaderId', String(bob.id));
  const bobUp = await api(`/api/files/upload?uploaderId=${bob.id}`, { method: 'POST', body: bobForm });
  const aWs = await wsAuth(alice.id);
  aWs.events.length = 0;
  aWs.ws.send(JSON.stringify({ type: 'file_msg', receiverId: bob.id, fileId: bobUp.json.file.id }));
  assert.match((await waitFor(aWs.events, 'error')).message, /无权发送该文件/);
  aWs.ws.close();
});

test('校验矩阵 · 对象/数组/畸形 JSON 不产生 5xx，进程存活', async () => {
  const alice = (await api('/api/users/search?q=alice')).json[0];
  const bob = (await api('/api/users/search?q=bob')).json[0];
  const group = await api('/api/groups/create', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ name: 'matrix', creatorId: alice.id, memberIds: [bob.id] }),
  });
  const groupId = group.json.group.id;

  const cases = [
    ['POST', '/api/users/login', { id: {} }],
    ['POST', '/api/users/register', { username: [] }],
    ['PUT', '/api/users/update', { id: {}, username: 'x' }],
    ['POST', '/api/friends/add', { userId: alice.id, friendId: {} }],
    ['POST', '/api/friends/add', { userId: {}, friendId: bob.id }],
    ['POST', '/api/friends/accept', { userId: alice.id, friendId: [] }],
    ['DELETE', '/api/friends', { userId: alice.id, friendId: {} }],
    ['POST', '/api/groups/create', { name: {}, creatorId: alice.id }],
    ['POST', '/api/groups/create', { name: 'x', creatorId: alice.id, memberIds: 'abc' }],
    ['POST', '/api/groups/add-member', { groupId: {}, userId: bob.id, opUserId: alice.id }],
    ['POST', '/api/groups/remove-member', { groupId, userId: [], opUserId: alice.id }],
    ['POST', '/api/groups/announcement', { groupId, userId: alice.id, announcement: {} }],
    ['POST', '/api/groups/transfer-admin', { groupId, fromUserId: alice.id, toUserId: {} }],
    ['POST', '/api/groups/toggle-mute', { userId: alice.id, groupId: {} }],
    ['POST', '/api/messages/recall', { messageId: {}, userId: alice.id }],
    ['POST', '/api/block/block', { userId: alice.id, blockedUserId: {} }],
    ['POST', '/api/block/unblock', { userId: alice.id, blockedUserId: [] }],
    ['POST', '/api/ai/interconnect', { targetIp: {} }],
    ['POST', '/api/ai/interconnect/accept', { targetIp: 'not-ip', userId: alice.id }],
  ];
  for (const [method, url, body] of cases) {
    const r = await api(url, { method, headers: J, body: JSON.stringify(body) });
    assert.ok(r.status >= 400 && r.status < 500, `${method} ${url} 应 4xx，实际 ${r.status} ${r.raw}`);
  }

  // query 数组 / 路径非法 ID
  assert.equal((await api('/api/users/search?q=a&q=b')).status, 400);
  assert.equal((await api('/api/users/search?q[]=a')).status, 400);
  assert.equal((await api('/api/users/me?id=1abc')).status, 400);
  assert.equal((await api(`/api/groups/9x?userId=${alice.id}`)).status, 400);
  assert.equal((await api(`/api/messages/private/${alice.id}/${alice.id}?limit=abc&userId=${alice.id}`)).status, 400);
  assert.equal((await api(`/api/files/2x/info?userId=${alice.id}`)).status, 400);
  assert.equal((await api('/api/ai/status?userId[x]=1')).status, 400);

  // 畸形 JSON
  const badJson = await fetch(BASE + '/api/users/register', { method: 'POST', headers: J, body: '{"x":' });
  assert.equal(badJson.status, 400);

  assert.ok(await isAlive(), '矩阵后服务器应存活');
});

test('WS 安全 · 非对象 payload/超大帧/未认证', async () => {
  for (const payload of ['null', '123', '"s"', 'true', '[1,2]', '{}', '{"type":null}']) {
    const ws = new WebSocket(`ws://${HOST}:${PORT}`);
    await new Promise((resolve, reject) => {
      ws.on('open', resolve);
      ws.on('error', reject);
    });
    ws.send(payload);
    await sleep(200);
    ws.close();
    assert.ok(await isAlive(), `发送 ${payload} 后服务器应存活`);
  }

  const big = new WebSocket(`ws://${HOST}:${PORT}`);
  await new Promise((resolve, reject) => {
    big.on('open', resolve);
    big.on('error', reject);
  });
  big.send('x'.repeat(2 * 1024 * 1024));
  await sleep(400);
  big.close();
  assert.ok(await isAlive(), '超大帧后服务器应存活');

  const unauth = new WebSocket(`ws://${HOST}:${PORT}`);
  const events = [];
  unauth.on('message', (raw) => {
    try {
      events.push(JSON.parse(raw.toString()));
    } catch {}
  });
  await new Promise((resolve) => unauth.on('open', resolve));
  unauth.send(JSON.stringify({ type: 'private_msg', receiverId: 1, content: 'x' }));
  const err = await waitFor(events, 'error');
  assert.match(err.message, /请先认证/);
  unauth.close();
});

test('AI · 本机/远端边界', async () => {
  const local = await api('/api/ai/status');
  assert.equal(local.status, 200);

  const remote = await registerAs('127.0.0.4', 'remote-ai-user');
  const status = await requestAs('127.0.0.4', 'GET', `/api/ai/status?userId=${remote.id}`);
  assert.equal(status.status, 200);
  assert.equal(status.json.openclaw, null);
  assert.equal(status.json.account, null);

  const reg = await requestAs('127.0.0.4', 'POST', '/api/ai/register', { username: 'evil' });
  assert.equal(reg.status, 403);
  const peers = await requestAs('127.0.0.4', 'GET', `/api/ai/peers?userId=${remote.id}`);
  assert.equal(peers.status, 403);
  const ws = await requestAs('127.0.0.4', 'GET', `/api/ai/workspace?userId=${remote.id}`);
  assert.equal(ws.status, 403);
});

test('错误边界 · 不存在目标/未知路由/正常流程', async () => {
  const alice = (await api('/api/users/search?q=alice')).json[0];
  const bob = (await api('/api/users/search?q=bob')).json[0];

  assert.equal(
    (await api('/api/friends/add', { method: 'POST', headers: J, body: JSON.stringify({ userId: alice.id, friendId: 987654321 }) })).status,
    404
  );
  assert.equal(
    (await api('/api/block/block', { method: 'POST', headers: J, body: JSON.stringify({ userId: alice.id, blockedUserId: 987654321 }) })).status,
    404
  );
  assert.equal((await api('/api/not-exist')).status, 404);

  // 正常流程回归：删除好友并重新添加
  assert.equal(
    (await api('/api/friends', { method: 'DELETE', headers: J, body: JSON.stringify({ userId: alice.id, friendId: bob.id }) })).status,
    200
  );
  await makeFriends(alice.id, bob.id);
  assert.ok((await api(`/api/friends?userId=${alice.id}`)).json.some((f) => f.id === bob.id));
  assert.ok(await isAlive());
});

test('安全 · 公开目录收敛 + Origin 校验 + 撤回脱敏 + 群成员控制', async () => {
  const J = { 'Content-Type': 'application/json' };

  // 公开目录：未登录 / 跨 IP
  const pubLocal = await register('pub-local');
  const pubRemote = await registerAs('127.0.0.2', 'pub-remote');
  const meAnon = await requestAs('127.0.0.2', 'GET', `/api/users/me?id=${pubLocal.id}`);
  assert.equal(meAnon.status, 401);
  const meOwn = await requestAs(
    '127.0.0.2',
    'GET',
    `/api/users/me?id=${pubLocal.id}&userId=${pubRemote.id}`
  );
  assert.equal(meOwn.status, 200);
  const meForeign = await requestAs(
    '127.0.0.2',
    'GET',
    `/api/users/me?id=${pubRemote.id}&userId=${pubLocal.id}`
  );
  assert.equal(meForeign.status, 403);

  assert.equal((await requestAs('127.0.0.2', 'GET', '/api/users/online')).status, 401);
  const online = await requestAs('127.0.0.2', 'GET', `/api/users/online?userId=${pubRemote.id}`);
  assert.equal(online.status, 200);
  assert.ok(Array.isArray(online.json));
  if (online.json.length > 0) assert.ok(online.json[0].id && !('created_at' in online.json[0]));

  const localSearch = await requestAs('127.0.0.2', 'GET', '/api/users/search?q=pub');
  assert.ok(Array.isArray(localSearch.json));
  assert.ok(localSearch.json.every((u) => u.ip === '127.0.0.2'));
  const globalSearch = await requestAs(
    '127.0.0.2',
    'GET',
    `/api/users/search?q=pub&userId=${pubRemote.id}`
  );
  assert.ok(globalSearch.json.some((u) => u.id === pubLocal.id));

  assert.equal((await api('/api/health')).status, 200);

  // 浏览器跨站写请求 / WebSocket 必须被拒绝
  const evilHttp = await fetch(BASE + '/api/users/register', {
    method: 'POST',
    headers: { ...J, Origin: 'http://evil.example' },
    body: JSON.stringify({ username: 'evil-origin' }),
  });
  assert.equal(evilHttp.status, 403);

  const evilWs = new WebSocket(`ws://${HOST}:${PORT}`, { headers: { Origin: 'http://evil.example' } });
  const evilClose = await new Promise((resolve) => {
    evilWs.on('close', (code, reason) => resolve({ code, reason: reason.toString() }));
    evilWs.on('error', () => {});
    setTimeout(() => resolve(null), 1500);
  });
  assert.ok(evilClose && evilClose.code === 1008, '跨站 WebSocket 应被 1008 拒绝');

  const goodWs = new WebSocket(`ws://${HOST}:${PORT}`, {
    headers: { Origin: `http://${HOST}:${PORT}` },
  });
  const goodEvents = [];
  goodWs.on('message', (raw) => {
    try { goodEvents.push(JSON.parse(raw.toString())); } catch {}
  });
  await new Promise((resolve, reject) => {
    goodWs.on('open', resolve);
    goodWs.on('error', reject);
  });
  goodWs.send(JSON.stringify({ type: 'auth', userId: pubLocal.id }));
  assert.ok(await waitFor(goodEvents, 'authenticated'));

  // 非法扩展名必须 400，而不是 500
  const badForm = new FormData();
  badForm.append('file', new Blob(['x']), 'evil.exe');
  badForm.append('uploaderId', String(pubLocal.id));
  const badUpload = await fetch(`${BASE}/api/files/upload?uploaderId=${pubLocal.id}`, {
    method: 'POST',
    body: badForm,
  });
  assert.equal(badUpload.status, 400);

  // 超大 offset / 数组 query 必须 400
  assert.equal(
    (await api(`/api/messages/private/${pubLocal.id}/${pubLocal.id}?offset=999999999999999999999999&userId=${pubLocal.id}`)).status,
    400
  );
  assert.equal(
    (await api(`/api/messages/private/${pubLocal.id}/${pubLocal.id}?limit[]=1&userId=${pubLocal.id}`)).status,
    400
  );

  // 未知 API 路由也必须是 JSON 错误
  const unknown = await api('/api/not-exist');
  assert.equal(unknown.status, 404);
  assert.match(unknown.raw, /"code":"NOT_FOUND"/);

  // 撤回必须脱敏并从相关方撤销文件访问
  const recallA = await register('recall-a');
  const recallB = await register('recall-b');
  await makeFriends(recallA.id, recallB.id);
  const aWs = await wsAuth(recallA.id);
  const bWs = await wsAuth(recallB.id);
  const form = new FormData();
  form.append('file', new Blob(['recall-secret']), 'secret.txt');
  form.append('uploaderId', String(recallA.id));
  const uploaded = await api(`/api/files/upload?uploaderId=${recallA.id}`, { method: 'POST', body: form });
  assert.equal(uploaded.status, 200);
  aWs.ws.send(JSON.stringify({ type: 'file_msg', receiverId: recallB.id, fileId: uploaded.json.file.id }));
  const sent = await waitFor(aWs.events, 'new_file_msg');
  assert.ok(sent);
  aWs.ws.send(JSON.stringify({ type: 'recall', messageId: sent.message.id }));
  const recalled = await waitFor(bWs.events, 'msg_recalled');
  assert.ok(recalled);
  assert.equal(recalled.message.content, '');
  assert.equal(recalled.message.file_id, null);
  assert.equal(recalled.message.file, null);

  const history = await api(`/api/messages/private/${recallA.id}/${recallB.id}?userId=${recallB.id}`);
  assert.equal(history.json[0].status, 'recalled');
  assert.equal(history.json[0].content, '');
  assert.equal(history.json[0].file_id, null);
  const downloadAsB = await fetch(`${BASE}/api/files/${uploaded.json.file.id}/download?userId=${recallB.id}`);
  assert.equal(downloadAsB.status, 403);
  const downloadAsA = await fetch(`${BASE}/api/files/${uploaded.json.file.id}/download?userId=${recallA.id}`);
  assert.equal(downloadAsA.status, 200);
  aWs.ws.close();
  bWs.ws.close();

  // 群聊：只能邀请好友、初始成员实时通知、转让/退群事件
  const gA = await register('group-a');
  const gB = await register('group-b');
  const gC = await register('group-c');
  await makeFriends(gA.id, gB.id);
  const gbWs = await wsAuth(gB.id);
  const nonFriendCreate = await api('/api/groups/create', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ name: 'bad-group', creatorId: gA.id, memberIds: [gC.id] }),
  });
  assert.equal(nonFriendCreate.status, 400);
  const groupCreate = await api('/api/groups/create', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ name: 'good-group', creatorId: gA.id, memberIds: [gB.id] }),
  });
  assert.equal(groupCreate.status, 200);
  const groupId = groupCreate.json.group.id;
  assert.ok(await waitFor(gbWs.events, 'group_added'));

  const nonFriendAdd = await api('/api/groups/add-member', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ groupId, userId: gC.id, opUserId: gA.id }),
  });
  assert.equal(nonFriendAdd.status, 400);

  const transfer = await api('/api/groups/transfer-admin', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ groupId, fromUserId: gA.id, toUserId: gB.id }),
  });
  assert.equal(transfer.status, 200);
  assert.ok(await waitFor(gbWs.events, 'group_updated'));
  gbWs.events.length = 0;

  const leave = await api('/api/groups/leave', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ groupId, userId: gA.id }),
  });
  assert.equal(leave.status, 200);
  assert.ok(await waitFor(gbWs.events, 'group_updated'));
  const ownerLeave = await api('/api/groups/leave', {
    method: 'POST',
    headers: J,
    body: JSON.stringify({ groupId, userId: gB.id }),
  });
  assert.equal(ownerLeave.status, 400);

  goodWs.close();
  gbWs.ws.close();
  assert.ok(await isAlive());
});

test('AI 互联 · 目标 IP 普通用户可看到自己的待确认请求且 token 不泄露', async () => {
  const target = await registerAs('127.0.0.2', 'ai-peer-target');
  const outsider = await registerAs('127.0.0.3', 'ai-peer-outsider');
  const db = new DatabaseSync(path.join(tmpDir, 'chat.db'));
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    db.prepare("INSERT INTO ai_peers (ip, status, token) VALUES (?, 'pending', ?)").run('127.0.0.2', 'target-secret');
  } finally {
    db.close();
  }
  const own = await requestAs('127.0.0.2', 'GET', `/api/ai/peers?userId=${target.id}`);
  assert.equal(own.status, 200);
  assert.equal(own.json.peers.length, 1);
  assert.equal(own.json.peers[0].ip, '127.0.0.2');
  assert.equal(own.json.peers[0].status, 'pending');
  assert.ok(!('token' in own.json.peers[0]));

  const other = await requestAs('127.0.0.3', 'GET', `/api/ai/peers?userId=${outsider.id}`);
  assert.equal(other.status, 403);
  assert.ok(await isAlive());
});
