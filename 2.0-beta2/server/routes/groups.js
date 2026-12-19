// 群聊相关 API
const express = require('express');
const Groups = require('../models/groups');
const Users = require('../models/users');
const Friends = require('../models/friends');
const { validate } = require('../validate');
const { requireIdentity } = require('../auth');
const { badRequest, forbidden, notFound } = require('../errors');
const {
  notifyGroupMemberAdded,
  notifyGroupMemberRemoved,
  notifyGroupUpdated,
  notifyGroupDeleted,
} = require('../ws');
const config = require('../config');

const router = express.Router();
const USER_QUERY = { userId: { type: 'id' } };
const MAX_INITIAL_MEMBERS = Math.max(0, config.LIMITS.members - 1);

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

function requireFriend(ownerId, targetId) {
  const rel = Friends.relationship(ownerId, targetId);
  if (!rel || rel.status !== 'accepted') throw badRequest('只能邀请好友加入群聊');
}

function notifyGroupRefresh(groupId, excludeIds = []) {
  const group = Groups.byId(groupId);
  if (!group) return;
  const exclude = new Set(excludeIds.map(Number));
  const members = Groups.members(groupId);
  notifyGroupUpdated(
    members.map((m) => m.id).filter((id) => !exclude.has(Number(id))),
    group,
    members
  );
}

router.post(
  '/create',
  validate({
    body: {
      name: { type: 'string', min: 1, max: config.LIMITS.groupName },
      creatorId: { type: 'id' },
      memberIds: {
        type: 'array',
        items: { type: 'id' },
        max: MAX_INITIAL_MEMBERS,
        required: false,
        default: [],
      },
    },
  }),
  requireIdentity({ field: 'creatorId' }),
  (req, res) => {
    const { name, creatorId, memberIds } = req.data.body;
    const uniqueMembers = [...new Set(memberIds)].filter((id) => id !== creatorId);
    for (const id of uniqueMembers) {
      if (!Users.byId(id)) throw notFound(`用户不存在: ${id}`);
      requireFriend(creatorId, id);
    }
    const group = Groups.create(name, creatorId, uniqueMembers);
    const members = Groups.members(group.id);
    for (const member of members) {
      if (Number(member.id) !== Number(creatorId)) notifyGroupMemberAdded(member.id, group);
    }
    res.json({ group, members });
  }
);

router.post(
  '/add-member',
  validate({ body: { groupId: { type: 'id' }, userId: { type: 'id' }, opUserId: { type: 'id' } } }),
  requireIdentity({ field: 'opUserId' }),
  (req, res) => {
    const { groupId, userId, opUserId } = req.data.body;
    const group = requireGroup(groupId);
    if (!Users.byId(userId)) throw notFound('用户不存在');
    requireAdmin(groupId, opUserId);

    const already = !!Groups.role(groupId, userId);
    if (already) return res.json({ members: Groups.members(groupId) });
    if (Groups.members(groupId).length >= config.LIMITS.members) {
      throw badRequest(`群成员不能超过 ${config.LIMITS.members} 人`);
    }
    requireFriend(opUserId, userId);
    Groups.addMember(groupId, userId);
    notifyGroupMemberAdded(userId, group);
    notifyGroupRefresh(groupId, [userId]);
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
    if (Number(group.creator_id) === Number(userId)) throw forbidden('不能移除群创建者');
    const wasMember = !!Groups.role(groupId, userId);
    Groups.removeMember(groupId, userId);
    if (wasMember) {
      notifyGroupMemberRemoved(userId, groupId);
      notifyGroupRefresh(groupId);
    }
    res.json({ members: Groups.members(groupId) });
  }
);

router.post(
  '/leave',
  validate({ body: { groupId: { type: 'id' }, userId: { type: 'id' } } }),
  requireIdentity({ field: 'userId' }),
  (req, res) => {
    const { groupId, userId } = req.data.body;
    const result = Groups.leave(groupId, userId);
    if (result.error === 'not_found') throw notFound('群不存在');
    if (result.error === 'creator') throw badRequest('群主请先转让管理员或解散群聊');
    if (result.error === 'not_member') throw notFound('你不是该群成员');
    // 发起退群的客户端由 HTTP 响应更新；只通知剩余成员刷新。
    notifyGroupRefresh(groupId);
    res.json({ success: true });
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
    const group = requireGroup(groupId);
    if (Number(group.creator_id) !== Number(userId)) throw forbidden('只有群创建者才能删除群聊');
    const members = Groups.members(groupId);
    Groups.delete(groupId, userId);
    notifyGroupDeleted(
      members.map((m) => m.id).filter((id) => Number(id) !== Number(userId)),
      groupId,
      group.name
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
    notifyGroupRefresh(groupId);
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
    notifyGroupRefresh(groupId);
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
