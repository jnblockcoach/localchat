// 好友相关 API
const express = require('express');
const Friends = require('../models/friends');
const Users = require('../models/users');
const { validate } = require('../validate');
const { requireIdentity } = require('../auth');
const { rateLimit } = require('../rate-limit');
const { badRequest, notFound } = require('../errors');
const {
  notifyFriendRequest,
  notifyRequestHandled,
  notifyNewFriend,
  notifyFriendRemoved,
} = require('../ws');
const config = require('../config');

const router = express.Router();
const IDS = { userId: { type: 'id' }, friendId: { type: 'id' } };

router.post(
  '/add',
  rateLimit(config.RATE.friendAdd),
  validate({ body: IDS }),
  requireIdentity({ field: 'userId' }),
  (req, res) => {
    const { userId, friendId } = req.data.body;
    if (userId === friendId) throw badRequest('不能添加自己为好友');

    const target = Users.byId(friendId);
    if (!target) throw notFound('用户不存在');

    if (target.is_ai) {
      Friends.autoFriend(userId, friendId);
      return res.json({ request: { status: 'accepted' }, friend: target });
    }
    if (Friends.relationship(userId, friendId)) throw badRequest('已存在好友或请求关系');

    const request = Friends.sendRequest(userId, friendId);
    notifyFriendRequest(userId, friendId);
    res.json({ request, friend: target });
  }
);

router.post(
  '/accept',
  validate({ body: IDS }),
  requireIdentity({ field: 'userId' }),
  (req, res) => {
    const { userId, friendId } = req.data.body;
    const result = Friends.accept(userId, friendId);
    if (!result) throw notFound('未找到好友请求');
    const friend = Users.byId(friendId);
    notifyRequestHandled(friendId, userId, 'accepted');
    notifyNewFriend(userId, friendId);
    notifyNewFriend(friendId, userId);
    res.json({ result, friend });
  }
);

router.post(
  '/reject',
  validate({ body: IDS }),
  requireIdentity({ field: 'userId' }),
  (req, res) => {
    const { userId, friendId } = req.data.body;
    if (!Friends.reject(userId, friendId)) throw notFound('未找到好友请求');
    notifyRequestHandled(friendId, userId, 'rejected');
    res.json({ success: true });
  }
);

router.get(
  '/',
  validate({ query: { userId: { type: 'id' } } }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => res.json(Friends.list(req.data.query.userId))
);

router.get(
  '/pending',
  validate({ query: { userId: { type: 'id' } } }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => res.json(Friends.pending(req.data.query.userId))
);

router.get(
  '/sent',
  validate({ query: { userId: { type: 'id' } } }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => res.json(Friends.sent(req.data.query.userId))
);

router.delete(
  '/',
  validate({ body: IDS }),
  requireIdentity({ field: 'userId' }),
  (req, res) => {
    const { userId, friendId } = req.data.body;
    Friends.remove(userId, friendId);
    notifyFriendRemoved(userId, friendId);
    res.json({ success: true });
  }
);

module.exports = router;
