// 统一参数校验层：所有 HTTP 路由 / WS 消息都通过 schema 声明参数，
// 业务代码只使用校验后的 req.data / payload，禁止裸 req.body/query 直达模型。
const { AppError } = require('./errors');
const { stripControl, stripControlSingleLine } = require('./sanitize');

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function fail(key) {
  throw new AppError(400, `参数不合法: ${key}`, 'VALIDATION');
}

function coerceId(raw, key) {
  if (typeof raw === 'number') {
    if (!Number.isSafeInteger(raw) || raw <= 0 || String(raw).length > 15) fail(key);
    return raw;
  }
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!/^\d{1,15}$/.test(s)) fail(key);
    const n = Number(s);
    if (!Number.isSafeInteger(n) || n <= 0) fail(key);
    return n;
  }
  return fail(key);
}

function coerceInt(raw, spec, key) {
  let n;
  if (typeof raw === 'number') {
    n = raw;
  } else if (typeof raw === 'string' && /^[-+]?\d+$/.test(raw.trim())) {
    n = Number(raw.trim());
  } else {
    fail(key);
  }
  if (!Number.isSafeInteger(n)) fail(key);
  if (spec.min !== undefined && n < spec.min) fail(key);
  if (spec.max !== undefined && n > spec.max) fail(key);
  return n;
}

function coerceString(raw, spec, key) {
  if (typeof raw === 'number' && spec.acceptNumber) raw = String(raw);
  if (typeof raw !== 'string') fail(key);
  let s = spec.multiline ? stripControl(raw) : stripControlSingleLine(raw);
  if (spec.trim !== false) s = s.trim();
  if (spec.min !== undefined && s.length < spec.min) fail(key);
  if (spec.max !== undefined && s.length > spec.max) fail(key);
  return s;
}

function coerceBool(raw, key) {
  if (raw === true || raw === 'true') return true;
  if (raw === false || raw === 'false') return false;
  return fail(key);
}

function coerceEnum(raw, spec, key) {
  const s = String(raw);
  if (!spec.values.includes(s)) fail(key);
  return s;
}

function coerce(raw, spec, key) {
  switch (spec.type) {
    case 'id':
      return coerceId(raw, key);
    case 'int':
      return coerceInt(raw, spec, key);
    case 'string':
      return coerceString(raw, spec, key);
    case 'bool':
      return coerceBool(raw, key);
    case 'enum':
      return coerceEnum(raw, spec, key);
    case 'array': {
      if (!Array.isArray(raw)) fail(key);
      if (spec.max !== undefined && raw.length > spec.max) fail(key);
      return raw.map((item, i) => coerce(item, spec.items, `${key}[${i}]`));
    }
    default:
      throw new Error(`未知的校验类型: ${spec.type}`);
  }
}

// 将 schema 编译为 (source) => normalized；未知字段忽略
function compileObject(schema) {
  return (source, label = '参数') => {
    if (source === undefined || source === null) source = {};
    if (!isPlainObject(source)) throw new AppError(400, `${label}格式不正确`, 'VALIDATION');
    const out = {};
    for (const [key, spec] of Object.entries(schema)) {
      const raw = source[key];
      const missing = raw === undefined || raw === null || raw === '';
      if (missing) {
        if (spec.required !== false) throw new AppError(400, `缺少参数: ${key}`, 'VALIDATION');
        if (Object.prototype.hasOwnProperty.call(spec, 'default')) out[key] = spec.default;
        continue;
      }
      out[key] = coerce(raw, spec, key);
    }
    return out;
  };
}

// Express 中间件：校验 body/query/params，结果写入 req.data
function validate(schema) {
  return (req, res, next) => {
    try {
      req.data = {
        body: schema.body ? compileObject(schema.body)(req.body, '请求体') : {},
        query: schema.query ? compileObject(schema.query)(req.query, '查询参数') : {},
        params: schema.params ? compileObject(schema.params)(req.params, '路径参数') : {},
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

// WS 消息校验：data 必须为普通对象，按 schema 返回规范化 payload
function validateWs(schema, data) {
  return compileObject(schema)(data, '消息');
}

module.exports = { validate, validateWs, compileObject };
