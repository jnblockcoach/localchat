// 群聊相关 API
const express = require('express');
const Groups = require('../models/groups');
const Users = require('../models/users');
const { validate } = require('../validate');
const { requireIdentity } = require('../auth');
const { badRequest, forbidden, notFound } = require('../errors');
const {
  notifyGroupMemberAdded,
  notifyGroupMemberRemoved,
  notifyGroupDeleted,
} = require('../ws');
const config = require('../config');

const router = express.Router();
const USER_QUERY = { userId: { type: 'id' } };

function requireGroup(groupId) {
  const group = Groups.byId(groupId);
  if (!group) throw notFound('群不存在');
  return group;
}

function requireMember(groupId, userId) {
  if (!Groups.role(groupId, userId)) throw forbidden('你不是该群成员');
}

function requireAdmin(groupId, userId) {
  if (!Groups.isAdmin(groupId, userId)) throw forbidden('只有群管理员才能执行该操作');
}

router.post(
  '/create',
  validate({
    body: {
      name: { type: 'string', min: 1, max: config.LIMITS.groupName },
      creatorId: { type: 'id' },
      memberIds: { type: 'array', items: { type: 'id' }, max: config.LIMITS.members, required: false, default: [] },
    },
  }),
  requireIdentity({ field: 'creatorId' }),
  (req, res) => {
    const { name, creatorId, memberIds } = req.data.body;
    const validMembers = [...new Set(memberIds)]
      .filter((id) => id !== creatorId && Users.byId(id))
      .slice(0, config.LIMITS.members);
    const group = Groups.create(name, creatorId, validMembers);
    res.json({ group, members: Groups.members(group.id) });
  }
);

router.post(
  '/add-member',
  validate({ body: { groupId: { type: 'id' }, userId: { type: 'id' }, opUserId: { type: 'id' } } }),
  requireIdentity({ field: 'opUserId' }),
  (req, res) => {
    const { groupId, userId, opUserId } = req.data.body;
    requireGroup(groupId);
    if (!Users.byId(userId)) throw notFound('用户不存在');
    requireAdmin(groupId, opUserId);
    if (Groups.members(groupId).length >= config.LIMITS.members) {
      throw badRequest(`群成员不能超过 ${config.LIMITS.members} 人`);
    }
    const already = !!Groups.role(groupId, userId);
    Groups.addMember(groupId, userId);
    if (!already) notifyGroupMemberAdded(userId, Groups.byId(groupId));
    res.json({ members: Groups.members(groupId) });
  }
);

router.post(
  '/remove-member',
  validate({ body: { groupId: { type: 'id' }, userId: { type: 'id' }, opUserId: { type: 'id' } } }),
  requireIdentity({ field: 'opUserId' }),
  (req, res) => {
    const { groupId, userId, opUserId } = req.data.body;
    const group = requireGroup(groupId);
    requireAdmin(groupId, opUserId);
    if (Number(group.creator_id) === userId) throw forbidden('不能移除群创建者');
    const wasMember = !!Groups.role(groupId, userId);
    Groups.removeMember(groupId, userId);
    if (wasMember) notifyGroupMemberRemoved(userId, groupId);
    res.json({ members: Groups.members(groupId) });
  }
);

router.get(
  '/',
  validate({ query: USER_QUERY }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => res.json(Groups.listForUser(req.data.query.userId))
);

router.get(
  '/:id/members',
  validate({ params: { id: { type: 'id' } }, query: USER_QUERY }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => {
    const groupId = req.data.params.id;
    requireGroup(groupId);
    requireMember(groupId, req.data.query.userId);
    res.json(Groups.members(groupId));
  }
);

router.get(
  '/:id',
  validate({ params: { id: { type: 'id' } }, query: USER_QUERY }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => {
    const groupId = req.data.params.id;
    const group = requireGroup(groupId);
    requireMember(groupId, req.data.query.userId);
    res.json({ group, members: Groups.members(groupId) });
  }
);

router.delete(
  '/:id',
  validate({ params: { id: { type: 'id' } }, query: USER_QUERY }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => {
    const groupId = req.data.params.id;
    const userId = req.data.query.userId;
    const group = Groups.byId(groupId);
    const members = group ? Groups.members(groupId) : [];
    if (!Groups.delete(groupId, userId)) throw forbidden('只有群创建者才能删除群聊');
    notifyGroupDeleted(
      members.map((m) => m.id).filter((id) => Number(id) !== Number(userId)),
      groupId,
      group ? group.name : ''
    );
    res.json({ success: true });
  }
);

router.post(
  '/announcement',
  validate({
    body: {
      groupId: { type: 'id' },
      userId: { type: 'id' },
      announcement: { type: 'string', min: 0, max: config.LIMITS.announcement, multiline: true, required: false, default: '' },
    },
  }),
  requireIdentity({ field: 'userId' }),
  (req, res) => {
    const { groupId, userId, announcement } = req.data.body;
    const group = Groups.setAnnouncement(groupId, userId, announcement);
    if (!group) throw forbidden('只有群创建者才能设置公告');
    res.json({ group });
  }
);

router.post(
  '/transfer-admin',
  validate({ body: { groupId: { type: 'id' }, fromUserId: { type: 'id' }, toUserId: { type: 'id' } } }),
  requireIdentity({ field: 'fromUserId' }),
  (req, res) => {
    const { groupId, fromUserId, toUserId } = req.data.body;
    const group = Groups.transfer(groupId, fromUserId, toUserId);
    if (!group) throw forbidden('无法转让管理员权限（仅群创建者可转让给群成员）');
    res.json({ group });
  }
);

router.post(
  '/toggle-mute',
  validate({ body: { userId: { type: 'id' }, groupId: { type: 'id' } } }),
  requireIdentity({ field: 'userId' }),
  (req, res) => {
    const { userId, groupId } = req.data.body;
    requireMember(groupId, userId);
    res.json({ muted: Groups.toggleMute(userId, groupId) });
  }
);

router.get(
  '/:id/muted',
  validate({ params: { id: { type: 'id' } }, query: USER_QUERY }),
  requireIdentity({ field: 'userId', source: 'query' }),
  (req, res) => {
    const groupId = req.data.params.id;
    const userId = req.data.query.userId;
    requireMember(groupId, userId);
    res.json({ muted: Groups.isMuted(userId, groupId) });
  }
);

module.exports = router;
