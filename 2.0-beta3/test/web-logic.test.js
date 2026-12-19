// 网页客户端纯逻辑测试：用最小 DOM/存储桩在 Node 中加载前端脚本
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const JS_DIR = path.join(__dirname, '..', 'public', 'js');

function createStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    key: (i) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
  };
}

function createContext() {
  const calls = [];
  const sandbox = {
    console: { log() {}, warn() {}, error() {} },
    document: {
      addEventListener() {},
      getElementById() {
        return null;
      },
      querySelectorAll() {
        return [];
      },
    },
    location: { protocol: 'http:', host: 'localhost:3000' },
    localStorage: createStorage(),
    fetch: async (url) => {
      calls.push(url);
      return { status: 200, text: async () => '{"ok":true}' };
    },
    FormData: class {
      append() {}
    },
    URL,
    URLSearchParams,
    AbortController,
    setTimeout,
    clearTimeout,
    alert() {},
    confirm() {
      return false;
    },
    prompt() {
      return null;
    },
  };
  sandbox.window = sandbox;
  sandbox.calls = calls;
  vm.createContext(sandbox);
  for (const file of ['api.js', 'cache.js', 'ws.js', 'ui.js', 'groups.js', 'chat.js', 'ai.js', 'events.js', 'app.js']) {
    vm.runInContext(fs.readFileSync(path.join(JS_DIR, file), 'utf8'), sandbox, { filename: file });
  }
  return sandbox;
}

test('web-logic · escapeHtml 属性安全', () => {
  const ctx = createContext();
  assert.equal(ctx.UI.escapeHtml('a"b<c>&d\'e'), 'a&quot;b&lt;c&gt;&amp;d&#39;e');
  assert.equal(ctx.UI.escapeHtml(null), '');
});

test('web-logic · Markdown 链接协议白名单与属性转义', () => {
  const ctx = createContext();
  const safe = ctx.UI.renderMarkdown('[x](https://example.com?a=1&b=2)');
  assert.match(safe, /<a href="https:\/\/example\.com\/?\?a=1&amp;b=2"/);
  const evil = ctx.UI.renderMarkdown('[x](javascript:alert(1))');
  assert.ok(!evil.includes('href='), evil);
  const quote = ctx.UI.renderMarkdown('[x](http://a" onmouseover="alert`1`" z=")');
  assert.ok(!quote.includes('onmouseover="alert'), quote);
});

test('web-logic · 消息渲染转义与撤回按钮', () => {
  const ctx = createContext();
  vm.runInContext('currentUser = { id: 1 }', ctx);
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const html = ctx.UI.renderMessage({
    id: 2,
    sender_id: 1,
    sender_name: 'alice',
    content: '<img src=x onerror=alert(1)> @bob',
    created_at: now,
    status: 'sent',
  });
  assert.ok(!html.includes('<img'), html);
  assert.ok(html.includes('&lt;img'));
  assert.ok(html.includes('APP.recallMessage(2)'));
  assert.ok(html.includes('mention-highlight'));
});

test('web-logic · 缓存按账号隔离、去重、撤回更新、登出清理', () => {
  const ctx = createContext();
  const CACHE = ctx.CACHE;
  CACHE.addMessage(1, 'friend', 2, { id: 10, content: 'a' });
  CACHE.addMessage(1, 'friend', 2, { id: 10, content: 'a' });
  assert.equal(CACHE.getMessages(1, 'friend', 2).length, 1);
  assert.equal(CACHE.getMessages(2, 'friend', 2).length, 0);
  CACHE.updateMessage(1, 'friend', 2, 10, { status: 'recalled' });
  assert.equal(CACHE.getMessages(1, 'friend', 2)[0].status, 'recalled');
  CACHE.addMessage(1, 'group', 3, { id: 11 });
  CACHE.clearUserCaches(1);
  assert.equal(CACHE.getMessages(1, 'friend', 2).length, 0);
  assert.equal(CACHE.getMessages(1, 'group', 3).length, 0);
});

test('web-logic · API query 编码与错误兜底', async () => {
  const ctx = createContext();
  const result = await ctx.API.getPrivateHistory(1, 2, 50, 1);
  assert.deepEqual(result, { ok: true });
  assert.equal(ctx.calls[0], '/api/messages/private/1/2?limit=50&userId=1');
  await ctx.API.searchUsers('a', 7);
  assert.equal(ctx.calls[1], '/api/users/search?q=a&userId=7');
  await ctx.API.getOnlineUsers(7);
  assert.equal(ctx.calls[2], '/api/users/online?userId=7');

  ctx.fetch = async () => {
    throw new Error('offline');
  };
  const failed = await ctx.API.getFriends(1);
  assert.equal(failed.error, '无法连接服务器');
});

test('web-logic · APP/UI 关键方法齐全', () => {
  const ctx = createContext();
  for (const name of ['init', 'login', 'logout', 'sendMessage', 'handleFileSelect', 'acceptFriend', 'createGroup', 'deleteGroup', 'aiSetup']) {
    assert.equal(typeof ctx.APP[name], 'function', `APP.${name}`);
  }
  for (const name of ['escapeHtml', 'renderMessage', 'renderMessages', 'renderSidebarList', 'loadChatView', 'selectChat']) {
    assert.equal(typeof ctx.UI[name], 'function', `UI.${name}`);
  }
});
