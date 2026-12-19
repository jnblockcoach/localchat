// 消息相关 API
const express = require('express');
const Messages = require('../models/messages');
const Groups = require('../models/groups');
const { validate } = require('../validate');
const { requireIdentity } = require('../auth');
const { forbidden } = require('../errors');
const { notifyMessageRecalled } = require('../ws');
const config = require('../config');

const router = express.Router();
const HISTORY_QUERY = {
  userId: { type: 'id' },
  limit: { type: 'int', min: 1, max: config.LIMITS.history, required: false, default: 100 },
  offset: { type: 'int', min: 0, max: config.LIMITS.historyOffset, required: false, default: 0 },
};

router.post(
  '/recall',
  validate({ body: { messageId: { type: 'id' }, userId: { type: 'id' } } }),
  requireIdentity({ field: 'userId' }),
  (req, res) => {
    const { messageId, userId } = req.data.body;
    const message = Messages.recall(messageId, userId);
    if (!message) throw forbidden('无法撤回（超过2分钟或不是消息发送者）');
    notifyMessageRecalled(message);
    res.json(message);
  }
);

router.get(
  '/private/:user1/:user2',
  validate({
    params: { user1: { type: 'id' }, user2: { type: 'id' } },
    query: HISTORY_QUERY,
  }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => {
    const { user1, user2 } = req.data.params;
    const { userId, limit, offset } = req.data.query;
    if (userId !== user1 && userId !== user2) throw forbidden('无权查看该对话');
    res.json(Messages.historyPrivate(user1, user2, limit, offset));
  }
);

router.get(
  '/group/:groupId',
  validate({
    params: { groupId: { type: 'id' } },
    query: HISTORY_QUERY,
  }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => {
    const groupId = req.data.params.groupId;
    const { userId, limit, offset } = req.data.query;
    if (!Groups.role(groupId, userId)) throw forbidden('你不是该群成员');
    res.json(Messages.historyGroup(groupId, limit, offset));
  }
);

module.exports = router;
