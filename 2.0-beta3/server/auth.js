// 身份校验中间件：账号 + 来源 IP 双要素，fail-closed
const { AppError } = require('./errors');
const { normalizeIp, isLocalIp, verifyAuthIp } = require('./auth-utils');
const Users = require('./models/users');

// 读取已校验的 claim（req.data[source][field]），通过后写入 req.authUserId
function requireIdentity({ field = 'userId', source = 'body' } = {}) {
  return (req, res, next) => {
    try {
      const claim = req.data && req.data[source] ? req.data[source][field] : undefined;
      const ip = normalizeIp(req.ip);

      if (claim === undefined) {
        if (isLocalIp(ip)) {
          req.authUserId = null;
          return next();
        }
        return next(new AppError(401, '缺少用户ID', 'UNAUTHORIZED'));
      }

      const user = Users.byId(claim);
      if (!user) return next(new AppError(401, '用户不存在', 'UNAUTHORIZED'));
      if (!verifyAuthIp(ip, user)) {
        return next(new AppError(403, '身份验证失败：该账号不属于当前设备 IP', 'FORBIDDEN'));
      }
      req.authUserId = user.id;
      next();
    } catch (err) {
      next(err);
    }
  };
}

// 仅服务器本机（AI 注册/互联发起）
function requireLocal(req, res, next) {
  if (!isLocalIp(normalizeIp(req.ip))) {
    return next(new AppError(403, '只有服务器本机可以执行该操作', 'FORBIDDEN'));
  }
  next();
}

// 可选身份：用于“未登录只能看本机结果、已登录可全局查询”的读接口。
// 字段缺失时不直接 401，由路由决定匿名可见范围；字段存在时仍严格校验。
function requireOptionalIdentity(options = {}) {
  const { field = 'userId', source = 'query' } = options;
  return (req, res, next) => {
    const claim = req.data && req.data[source] ? req.data[source][field] : undefined;
    if (claim === undefined) {
      req.authUserId = null;
      return next();
    }
    return requireIdentity(options)(req, res, next);
  };
}

module.exports = { requireIdentity, requireOptionalIdentity, requireLocal };
