// IP 工具（无数据库依赖，供中间件/限流/WS 共用）
const os = require('os');

function normalizeIp(ip) {
  let value = String(ip || '').trim();
  value = value.replace(/^::ffff:/i, '');
  if (value.startsWith('[') && value.endsWith(']')) value = value.slice(1, -1);
  const zone = value.indexOf('%');
  if (zone !== -1) value = value.slice(0, zone);
  if (value.includes(':')) {
    // 用 URL 解析器把 IPv6 压缩成统一文本形式；失败时保留原值。
    try {
      const hostname = new URL(`http://[${value}]/`).hostname;
      value = hostname.startsWith('[') && hostname.endsWith(']') ? hostname.slice(1, -1) : hostname;
    } catch {}
  }
  return value.toLowerCase();
}

function isLocalIp(ip) {
  const normalized = normalizeIp(ip);
  if (normalized === '127.0.0.1' || normalized === '::1') return true;
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (!net.internal && normalizeIp(net.address) === normalized) return true;
    }
  }
  return false;
}

function verifyAuthIp(ip, user) {
  if (!user) return false;
  return isLocalIp(ip) || normalizeIp(ip) === normalizeIp(user.ip);
}

module.exports = { normalizeIp, isLocalIp, verifyAuthIp };
