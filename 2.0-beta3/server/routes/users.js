// 用户相关 API
const express = require('express');
const Users = require('../models/users');
const { validate } = require('../validate');
const { requireIdentity, requireOptionalIdentity } = require('../auth');
const { rateLimit } = require('../rate-limit');
const { normalizeIp, verifyAuthIp } = require('../auth-utils');
const { parseId } = require('../util/parse');
const { notFound, forbidden } = require('../errors');
const { clients } = require('../ws');
const config = require('../config');

const router = express.Router();
const USERNAME = { type: 'string', min: 1, max: config.LIMITS.username };

router.post(
  '/register',
  rateLimit(config.RATE.register),
  validate({ body: { username: USERNAME } }),
  (req, res) => {
    const ip = normalizeIp(req.ip);
    const user = Users.create(ip, req.data.body.username);
    user.ip_index = Users.accountIndex(ip, user.id);
    res.json({ user });
  }
);

router.post(
  '/login',
  rateLimit(config.RATE.login),
  validate({ body: { id: { type: 'string', min: 1, max: config.LIMITS.loginId, acceptNumber: true } } }),
  (req, res) => {
    const raw = req.data.body.id.trim();
    let user = null;
    if (raw.startsWith('openclaw-')) {
      user = Users.byDisplayId(raw);
    } else {
      const id = parseId(raw);
      user = id ? Users.byId(id) : null;
    }
    if (!user) throw notFound('用户不存在');
    if (!verifyAuthIp(req.ip, user)) {
      throw forbidden('身份验证失败：该账号不属于当前设备 IP');
    }
    user.ip_index = Users.accountIndex(user.ip, user.id);
    res.json({ user });
  }
);

router.get('/by-ip', (req, res) => {
  res.json(Users.byIpWithIndex(normalizeIp(req.ip)));
});

router.put(
  '/update',
  validate({ body: { id: { type: 'id' }, username: USERNAME } }),
  requireIdentity({ field: 'id' }),
  (req, res) => {
    const { id, username } = req.data.body;
    const user = Users.updateName(id, username);
    if (!user) throw notFound('用户不存在');
    res.json(user);
  }
);

router.get(
  '/search',
  validate({
    query: {
      q: { type: 'string', min: 0, max: 50, required: false, default: '' },
      userId: { type: 'id', required: false },
    },
  }),
  requireOptionalIdentity({ field: 'userId', source: 'query' }),
  (req, res) => {
    const { q, userId } = req.data.query;
    if (!q) return res.json([]);
    // 登录页匿名搜索只在本机 IP 内查找；登录后携带 userId 才允许全局搜索。
    if (userId !== undefined) return res.json(Users.search(q));
    res.json(Users.searchByIp(normalizeIp(req.ip), q));
  }
);

router.get(
  '/me',
  validate({ query: { id: { type: 'id' }, userId: { type: 'id', required: false } } }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => {
    const user = Users.byId(req.data.query.id);
    if (!user) throw notFound('用户不存在');
    user.ip_index = Users.accountIndex(user.ip, user.id);
    res.json(user);
  }
);

router.get(
  '/online',
  validate({ query: { userId: { type: 'id', required: false } } }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => {
    const users = Array.from(clients.keys())
      .map((id) => Users.byId(id))
      .filter(Boolean)
      .map((u) => ({
        id: u.id,
        ip: u.ip,
        username: u.username,
        is_ai: u.is_ai,
        display_id: u.display_id,
      }));
    res.json(users);
  }
);

module.exports = router;
