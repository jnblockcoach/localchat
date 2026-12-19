// IP 工具单元测试
const test = require('node:test');
const assert = require('node:assert');
const { normalizeIp, isLocalIp, verifyAuthIp } = require('../server/auth-utils');

test('auth-utils · IP 规范化', () => {
  assert.equal(normalizeIp('::ffff:192.168.1.5'), '192.168.1.5');
  assert.equal(normalizeIp('192.168.1.5'), '192.168.1.5');
  assert.equal(normalizeIp('2001:0DB8:0:0:0:0:0:1'), '2001:db8::1');
  assert.equal(normalizeIp('[2001:0db8::1]'), '2001:db8::1');
  assert.equal(normalizeIp('fe80::1%eth0'), 'fe80::1');
  assert.equal(normalizeIp(undefined), '');
});

test('auth-utils · 本机判断', () => {
  assert.equal(isLocalIp('127.0.0.1'), true);
  assert.equal(isLocalIp('::1'), true);
  assert.equal(isLocalIp('::ffff:127.0.0.1'), true);
  assert.equal(isLocalIp('203.0.113.7'), false);
});

test('auth-utils · 账号 IP 归属', () => {
  const user = { id: 1, ip: '203.0.113.9' };
  assert.equal(verifyAuthIp('203.0.113.9', user), true);
  assert.equal(verifyAuthIp('::ffff:203.0.113.9', user), true);
  assert.equal(verifyAuthIp('2001:0DB8::1', { ip: '2001:db8::1' }), true);
  assert.equal(verifyAuthIp('127.0.0.1', user), true);
  assert.equal(verifyAuthIp('203.0.113.7', user), false);
  assert.equal(verifyAuthIp('203.0.113.9', null), false);
});
