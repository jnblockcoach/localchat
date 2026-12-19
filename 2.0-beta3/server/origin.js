// 浏览器来源校验：阻止跨站 WebSocket / 跨站写请求借用受害者的局域网 IP。
// 非浏览器客户端（CLI/便携版/OpenClaw 插件）通常不发送 Origin，保持兼容。
const { AppError } = require('./errors');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function configuredOrigins() {
  return String(process.env.LOCALCHAT_ALLOWED_ORIGINS || '')
    .split(',')
    .map((value) => value.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  if (typeof origin !== 'string' || !origin || origin === 'null') return false;

  let parsed;
  try {
    parsed = new URL(origin);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const normalized = origin.replace(/\/+$/, '');
  if (configuredOrigins().includes(normalized)) return true;

  const host = String(req.headers.host || '').trim().toLowerCase();
  if (!host) return false;
  return parsed.host.toLowerCase() === host;
}

function requireSameOrigin(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();
  if (!isAllowedOrigin(req)) {
    return next(new AppError(403, '来源校验失败：拒绝跨站请求', 'FORBIDDEN'));
  }
  next();
}

module.exports = { isAllowedOrigin, requireSameOrigin };
