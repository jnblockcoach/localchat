// 用户相关 API
const express = require('express');
const Users = require('../models/users');
const { validate } = require('../validate');
const { requireIdentity } = require('../auth');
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
  validate({ query: { q: { type: 'string', min: 0, max: 50, required: false, default: '' } } }),
  (req, res) => {
    const q = req.data.query.q;
    if (!q) return res.json([]);
    res.json(Users.search(q));
  }
);

router.get(
  '/me',
  validate({ query: { id: { type: 'id' } } }),
  (req, res) => {
    const user = Users.byId(req.data.query.id);
    if (!user) throw notFound('用户不存在');
    user.ip_index = Users.accountIndex(user.ip, user.id);
    res.json(user);
  }
);

router.get('/online', (req, res) => {
  const users = Array.from(clients.keys())
    .map((id) => Users.byId(id))
    .filter(Boolean);
  res.json(users);
});

module.exports = router;
