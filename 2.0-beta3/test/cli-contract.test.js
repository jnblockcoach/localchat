// CLI 结构契约 + 协议客户端 URL 构建测试
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const TERM_DIR = path.join(ROOT, 'cli', 'term');
const termSources = fs
  .readdirSync(TERM_DIR)
  .filter((f) => f.endsWith('.js'))
  .map((f) => fs.readFileSync(path.join(TERM_DIR, f), 'utf8'));
const clientSource = fs.readFileSync(path.join(ROOT, 'shared', 'client.js'), 'utf8');

function definedMethods(source) {
  return new Set([...source.matchAll(/^ {2}([a-zA-Z_]\w*)\(/gm)].map((m) => m[1]));
}

test('cli · term 模块引用的 client 方法均已定义', () => {
  const defined = definedMethods(clientSource);
  const refs = new Set();
  for (const source of termSources) {
    for (const match of source.matchAll(/this\.client\.([a-zA-Z_]\w*)\(/g)) refs.add(match[1]);
  }
  const missing = [...refs].filter((name) => !defined.has(name));
  assert.deepEqual(missing, [], `Client 缺少方法: ${missing.join(', ')}`);
});

test('cli · TerminalUI 可实例化且关键方法齐全', () => {
  const TerminalUI = require('../cli/term');
  const handlers = {};
  const ui = new TerminalUI({ on(type, handler) { handlers[type] = handler; }, ws: null, baseUrl: 'http://127.0.0.1:3000' });
  for (const name of ['run', '_loginFlow', '_showMainScreen', '_handleCommand', '_setupWsHandlers', '_startKeyHandler', '_doEsc', '_exit']) {
    assert.equal(typeof ui[name], 'function', `缺少 ${name}`);
  }
  assert.equal(ui._commands.length, 27);
  assert.equal(ui._displayWidth('abc'), 3);
  assert.equal(ui._displayWidth('中文'), 4);
  assert.equal(ui._clientPort(), 3000);
  assert.match(ui._fmtTime('2026-01-01 00:00:00'), /^\d{2}:\d{2}$/);
  for (const type of ['new_private_msg', 'new_group_msg', 'msg_recalled', 'friend_request', 'group_removed', 'kicked']) {
    assert.equal(typeof handlers[type], 'function', `未注册 WS 处理器 ${type}`);
  }
});

test('cli · Client URL/请求方法构建', async () => {
  const Client = require('../cli/client');
  const calls = [];
  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    calls.push({ url, options });
    return { status: 200, text: async () => '{"ok":true}' };
  };
  try {
    const client = new Client('127.0.0.1', 3000);
    assert.deepEqual(await client.getFriends(5), { ok: true });
    assert.equal(calls[0].url, 'http://127.0.0.1:3000/api/friends?userId=5');

    await client.getPrivateHistory(1, 2, 50, 1);
    assert.equal(calls[1].url, 'http://127.0.0.1:3000/api/messages/private/1/2?limit=50&userId=1');

    await client.login(3);
    assert.equal(calls[2].options.method, 'POST');
    assert.equal(calls[2].options.body, '{"id":3}');

    await client.deleteGroup(7, 1);
    assert.equal(calls[3].options.method, 'DELETE');
    assert.equal(calls[3].url, 'http://127.0.0.1:3000/api/groups/7?userId=1');

    client.setServer('10.0.0.5', 3100);
    assert.equal(client.baseUrl, 'http://10.0.0.5:3100');
    assert.equal(client.wsUrl, 'ws://10.0.0.5:3100');
    client.disconnect();

    const tlsClient = new Client('10.0.0.5', 443, true);
    assert.equal(tlsClient.baseUrl, 'https://10.0.0.5:443');
    assert.equal(tlsClient.wsUrl, 'wss://10.0.0.5:443');
    tlsClient.setServer('::1', 3443, true);
    assert.equal(tlsClient.baseUrl, 'https://[::1]:3443');
    assert.equal(tlsClient.wsUrl, 'wss://[::1]:3443');
    tlsClient.disconnect();
  } finally {
    global.fetch = originalFetch;
  }
});

test('cli · parseArgs 支持 TLS/URL', () => {
  const { parseArgs } = require('../cli');
  assert.deepEqual(parseArgs(['--server', 'https://10.0.0.5:3443']), { server: '10.0.0.5', port: 3443, tls: true });
  assert.deepEqual(parseArgs(['--server', '10.0.0.5', '--port', '3443', '--tls']), {
    server: '10.0.0.5',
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
