// 前端 DOM 契约静态检查：JS 引用的元素 ID / APP/UI 方法 / API 方法必须存在。
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const PUBLIC = path.join(__dirname, '..', 'public');
const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
const files = ['api.js', 'cache.js', 'ws.js', 'ui.js', 'groups.js', 'chat.js', 'ai.js', 'events.js', 'app.js'];
const sources = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(PUBLIC, 'js', f), 'utf8')]));
const allJs = Object.values(sources).join('\n');

const htmlIds = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
// 运行时动态创建的 ID
const dynamicIds = new Set([
  'ai-retry-btn',
  'ai-workspace-btn',
  'ai-register-btn',
  'ai-peer-ip',
  'ai-peer-btn',
  'ai-peer-token',
  'ai-peer-list',
  'connection-status',
]);

function definedMethods(source) {
  const set = new Set();
  for (const line of source.split('\n')) {
    const match = line.match(/^ {2}(?:async )?([a-zA-Z_]\w*)\s*\(/);
    if (match) set.add(match[1]);
  }
  return set;
}

test('web · index.html 脚本文件存在且顺序正确', () => {
  const scripts = [...html.matchAll(/<script src="\/js\/([^"]+)"><\/script>/g)].map((m) => m[1]);
  assert.deepEqual(scripts, files);
  for (const file of scripts) {
    assert.ok(fs.existsSync(path.join(PUBLIC, 'js', file)), `缺少脚本 ${file}`);
  }
});

test('web · 所有 getElementById/UI.el 引用的 ID 都存在于 HTML（或为运行时动态 ID）', () => {
  const refs = new Set();
  for (const match of allJs.matchAll(/(?:UI\.(?:el|getEl)|document\.getElementById)\(\s*'([^']+)'/g)) {
    refs.add(match[1]);
  }
  const missing = [...refs].filter((id) => !htmlIds.has(id) && !dynamicIds.has(id));
  assert.deepEqual(missing, [], `HTML 中缺少这些 ID: ${missing.join(', ')}`);
});

test('web · data-close 指向的弹窗 ID 都存在', () => {
  const targets = [...html.matchAll(/data-close="([^"]+)"/g)].map((m) => m[1]);
  const missing = targets.filter((id) => !htmlIds.has(id));
  assert.deepEqual(missing, [], `data-close 指向不存在的 ID: ${missing.join(', ')}`);
});

test('web · APP 方法引用均已定义', () => {
  const defined = definedMethods(['app.js', 'groups.js', 'chat.js', 'ai.js', 'events.js'].map((f) => sources[f]).join('\n'));
  const refs = new Set([...allJs.matchAll(/APP\.([a-zA-Z_]\w*)\s*\(/g)].map((m) => m[1]));
  const missing = [...refs].filter((name) => !defined.has(name));
  assert.deepEqual(missing, [], `APP 缺少方法: ${missing.join(', ')}`);
});

test('web · UI 方法引用均已定义', () => {
  const defined = definedMethods(sources['ui.js']);
  const refs = new Set([...allJs.matchAll(/UI\.([a-zA-Z_]\w*)\s*\(/g)].map((m) => m[1]));
  const missing = [...refs].filter((name) => !defined.has(name));
  assert.deepEqual(missing, [], `UI 缺少方法: ${missing.join(', ')}`);
});

test('web · API 方法引用均已定义', () => {
  const defined = new Set(
    [...sources['api.js'].matchAll(/^ {4}([a-zA-Z_]\w*):/gm)].map((m) => m[1])
  );
  const refs = new Set([...allJs.matchAll(/API\.([a-zA-Z_]\w*)\s*\(/g)].map((m) => m[1]));
  const missing = [...refs].filter((name) => !defined.has(name));
  assert.deepEqual(missing, [], `API 缺少方法: ${missing.join(', ')}`);
});
