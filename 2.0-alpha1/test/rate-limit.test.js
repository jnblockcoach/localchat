// 限流单元测试：429、按 IP 聚合、桶上限
const test = require('node:test');
const assert = require('node:assert');
const { rateLimit, bucketCount } = require('../server/rate-limit');

function mockReq(ip = '127.0.0.1', urlPath = '/api/test') {
  return { ip, method: 'GET', baseUrl: '', path: urlPath };
}
function mockRes() {
  const res = { statusCode: null, body: null };
  res.status = (c) => {
    res.statusCode = c;
    return res;
  };
  res.json = (b) => {
    res.body = b;
    return res;
  };
  res.setHeader = () => {};
  return res;
}
function run(mw, req) {
  let passed = false;
  const res = mockRes();
  mw(req, res, () => {
    passed = true;
  });
  return { passed, res };
}

test('rate-limit · 窗口内放行、超限 429', () => {
  const mw = rateLimit({ windowMs: 60000, max: 2 });
  assert.equal(run(mw, mockReq()).passed, true);
  assert.equal(run(mw, mockReq()).passed, true);
  const third = run(mw, mockReq());
  assert.equal(third.passed, false);
  assert.equal(third.res.statusCode, 429);
  assert.equal(run(mw, mockReq('10.0.0.9')).passed, true);
});

test('rate-limit · keyBy=ip 时不同路径共享同一 IP 桶', () => {
  const mw = rateLimit({ windowMs: 60000, max: 2, keyBy: 'ip' });
  assert.equal(run(mw, mockReq('10.1.1.1', '/a')).passed, true);
  assert.equal(run(mw, mockReq('10.1.1.1', '/b')).passed, true);
  assert.equal(run(mw, mockReq('10.1.1.1', '/c')).passed, false);
});

test('rate-limit · 桶数量硬上限，海量不同路径不膨胀', () => {
  const mw = rateLimit({ windowMs: 60000, max: 1000000 });
  const res = mockRes();
  const started = Date.now();
  for (let i = 0; i < 25000; i++) {
    mw({ ip: '10.9.9.9', method: 'GET', baseUrl: '/api', path: '/x' + i }, res, () => {});
  }
  assert.ok(bucketCount() <= 20000, `桶数量应受限，实际 ${bucketCount()}`);
  assert.ok(Date.now() - started < 5000, '不应随桶数量线性变慢');
});
