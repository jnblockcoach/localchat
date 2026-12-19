// 拉黑相关 API
const express = require('express');
const Blocks = require('../models/blocks');
const Users = require('../models/users');
const { validate } = require('../validate');
const { requireIdentity } = require('../auth');
const { badRequest, notFound } = require('../errors');

const router = express.Router();

router.post(
  '/block',
  validate({ body: { userId: { type: 'id' }, blockedUserId: { type: 'id' } } }),
  requireIdentity({ field: 'userId' }),
  (req, res) => {
    const { userId, blockedUserId } = req.data.body;
    if (userId === blockedUserId) throw badRequest('不能拉黑自己');
    if (!Users.byId(blockedUserId)) throw notFound('用户不存在');
    Blocks.block(userId, blockedUserId);
    res.json({ success: true });
  }
);

router.post(
  '/unblock',
  validate({ body: { userId: { type: 'id' }, blockedUserId: { type: 'id' } } }),
  requireIdentity({ field: 'userId' }),
  (req, res) => {
    const { userId, blockedUserId } = req.data.body;
    Blocks.unblock(userId, blockedUserId);
    res.json({ success: true });
  }
);

router.get(
  '/',
  validate({ query: { userId: { type: 'id' } } }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => res.json(Blocks.list(req.data.query.userId))
);

module.exports = router;
