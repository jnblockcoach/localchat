// 日志轮转与请求日志开关
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'localchat20-log-'));
process.env.LOCALCHAT_DATA_DIR = TMP;
process.env.LOCALCHAT_LOG_MAX_BYTES = '300';
process.env.LOCALCHAT_LOG_REQUESTS = '0';

const LOG_DIR = path.join(TMP, 'logs');
const orig = { log: console.log, warn: console.warn, error: console.error };
console.log = () => {};
console.warn = () => {};
console.error = () => {};

const logger = require('../server/logger');

test.after(() => {
  console.log = orig.log;
  console.warn = orig.warn;
  console.error = orig.error;
  try {
    fs.rmSync(TMP, { recursive: true, force: true });
  } catch {}
});

test('logger · 超过阈值自动轮转', () => {
  for (let i = 0; i < 20; i++) logger.info('x'.repeat(100) + '#' + i);
  const files = fs.readdirSync(LOG_DIR).filter((f) => f.endsWith('.log'));
  assert.ok(files.length >= 2, `应发生轮转: ${files.join(',')}`);
  const current = files.find((f) => /^server-\d{4}-\d{2}-\d{2}\.log$/.test(f));
  assert.ok(current, '当前日志文件应存在');
  assert.ok(fs.statSync(path.join(LOG_DIR, current)).size <= 500);
});

test('logger · 关闭逐请求日志时不挂 finish 监听', () => {
  let finishBound = false;
  let nextCalled = false;
  logger.request(
    { method: 'GET', originalUrl: '/x' },
    { on: () => { finishBound = true; } },
    () => { nextCalled = true; }
  );
  assert.equal(nextCalled, true);
  assert.equal(finishBound, false);
});
