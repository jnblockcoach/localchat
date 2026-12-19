// 统一校验层单元测试
const test = require('node:test');
const assert = require('node:assert');
const { compileObject, validateWs } = require('../server/validate');

const body = compileObject({
  id: { type: 'id' },
  name: { type: 'string', min: 1, max: 10 },
  note: { type: 'string', min: 0, max: 20, multiline: true, required: false, default: '' },
  flag: { type: 'bool', required: false },
  limit: { type: 'int', min: 1, max: 100, required: false, default: 50 },
  ids: { type: 'array', items: { type: 'id' }, max: 3, required: false, default: [] },
});

test('validate · 正常值与类型归一化', () => {
  const out = body({ id: '12', name: '  alice  ', flag: 'true', limit: '10', ids: ['1', 2] });
  assert.deepEqual(out, { id: 12, name: 'alice', note: '', flag: true, limit: 10, ids: [1, 2] });
});

test('validate · 可选字段缺省与空串', () => {
  assert.deepEqual(body({ id: 1, name: 'x' }), { id: 1, name: 'x', note: '', limit: 50, ids: [] });
  assert.equal(body({ id: 1, name: 'x', note: '' }).note, '');
});

test('validate · 严格拒绝对象/数组/布尔/浮点 ID', () => {
  for (const bad of [{}, [], true, 1.5, '1abc', '1.2', -1, 0, '9'.repeat(16)]) {
    assert.throws(() => body({ id: bad, name: 'x' }), /参数不合法/, `id=${JSON.stringify(bad)}`);
  }
});

test('validate · 必填缺失与类型错误', () => {
  assert.throws(() => body({ name: 'x' }), /缺少参数: id/);
  assert.throws(() => body({ id: 1 }), /缺少参数: name/);
  assert.throws(() => body({ id: 1, name: 123 }), /参数不合法: name/);
  assert.throws(() => body({ id: 1, name: 'x', flag: 'yes' }), /参数不合法: flag/);
  assert.throws(() => body({ id: 1, name: 'x', ids: 'nope' }), /参数不合法: ids/);
  assert.throws(() => body({ id: 1, name: 'x', ids: [1, 2, 3, 4] }), /参数不合法: ids/);
});

test('validate · int 严格拒绝数组/布尔/浮点/科学计数/超大值', () => {
  for (const bad of [[], [1], {}, true, false, 1.5, '1e2', '0x10', '1.0', '9'.repeat(20), 1e20]) {
    assert.throws(() => body({ id: 1, name: 'x', limit: bad }), /参数不合法: limit/, `limit=${JSON.stringify(bad)}`);
  }
  assert.equal(body({ id: 1, name: 'x', limit: '10' }).limit, 10);
  assert.equal(body({ id: 1, name: 'x', limit: '+10' }).limit, 10);
});

test('validate · 字符串长度/多行控制字符清洗', () => {
  assert.throws(() => body({ id: 1, name: '' }), /缺少参数: name/);
  assert.throws(() => body({ id: 1, name: 'x'.repeat(11) }), /参数不合法: name/);
  const out = body({ id: 1, name: 'x', note: 'a\u001b[31mb\nc' });
  assert.equal(out.note, 'a[31mb\nc');
});

test('validate · 非对象输入被拒绝', () => {
  assert.throws(() => body(null), /格式不正确|缺少参数/);
  assert.throws(() => body([]), /格式不正确/);
  assert.throws(() => body('x'), /格式不正确/);
});

test('validateWs · 忽略 type 等未知字段并返回规范化结果', () => {
  const schema = { userId: { type: 'id' } };
  assert.deepEqual(validateWs(schema, { type: 'auth', userId: '3', extra: 1 }), { userId: 3 });
  assert.throws(() => validateWs(schema, { type: 'auth', userId: {} }), /参数不合法/);
});
