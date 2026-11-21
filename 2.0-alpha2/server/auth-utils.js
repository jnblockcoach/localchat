// IP 工具（无数据库依赖，供中间件/限流/WS 共用）
const os = require('os');

function normalizeIp(ip) {
  return String(ip || '').replace(/^::ffff:/, '');
}

function isLocalIp(ip) {
  const normalized = normalizeIp(ip);
  if (normalized === '127.0.0.1' || normalized === '::1') return true;
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (!net.internal && net.address === normalized) return true;
    }
  }
  return false;
}

function verifyAuthIp(ip, user) {
  if (!user) return false;
  return isLocalIp(ip) || normalizeIp(ip) === normalizeIp(user.ip);
}

module.exports = { normalizeIp, isLocalIp, verifyAuthIp };
