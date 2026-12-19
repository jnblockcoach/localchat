const fs = require('fs');
const path = require('path');

module.exports = {
_initCommands() {
    this._commands = [
      { name: '/help',            desc: '显示帮助' },
      { name: '/quit',            desc: '退出程序' },
      { name: '/friends',         desc: '刷新并显示好友列表' },
      { name: '/groups',          desc: '刷新并显示群聊列表' },
      { name: '/requests',        desc: '查看待处理的好友请求' },
      { name: '/accept <ID>',     desc: '接受好友请求' },
      { name: '/add <ID>',        desc: '添加好友' },
      { name: '/unfriend <ID>',   desc: '删除好友' },
      { name: '/block <ID>',      desc: '拉黑用户' },
      { name: '/unblock <ID>',    desc: '取消拉黑' },
      { name: '/blocklist',       desc: '查看黑名单' },
      { name: '/rename <新昵称>', desc: '修改昵称' },
      { name: '/send <文件路径>', desc: '发送文件 (支持 md/txt/图片/音频/视频)' },
      { name: '/search <q>',      desc: '搜索用户 (昵称/IP)' },
      { name: '/online',          desc: '显示在线用户' },
      { name: '/info <ID>',       desc: '查看用户或群聊信息' },
      { name: '/msg <ID>',        desc: '打开与好友的私聊' },
      { name: '/groupmsg <ID>',   desc: '打开群聊' },
      { name: '/create <name>',   desc: '创建群聊' },
      { name: '/addmember <GID> <UID>',  desc: '添加群成员' },
      { name: '/rmmember <GID> <UID>',   desc: '移除群成员' },
      { name: '/mute <GID>',      desc: '切换群聊免打扰' },
      { name: '/announce <GID> <text>',  desc: '设置群公告' },
      { name: '/deletegroup <GID>',      desc: '删除群聊 (创建者)' },
      { name: '/transfer <GID> <UID>',   desc: '转让管理员权限' },
      { name: '/leave <GID>',            desc: '退出群聊（群主需先转让/解散）' },
      { name: '/recall <MID>',    desc: '撤回消息 (2分钟内)' },
    ];
  },

async _submitInput() {
    const content = this.inputBuffer.trim();
    this.inputBuffer = '';

    if (content.startsWith('/')) {
      await this._handleCommand(content);
    } else {
      if (!this.currentChatType || !this.currentChatId) {
        this._appendSystemMsg('先选择聊天对象（←→选标签 Enter确认 ↑↓选人 Enter进入）或输入 /help 查看帮助');
        this._drawInputBar();
        this._setCursorToInput();
        return;
      }
      if (this.currentChatType === 'friend') {
        this.client.sendPrivateMsg(this.currentChatId, content);
      } else {
        this.client.sendGroupMsg(this.currentChatId, content);
      }
    }

    this._drawInputBar();
    this._setCursorToInput();
  },

async _loadChatHistory(type, id) {
    try {
      let messages;
      if (type === 'friend') {
        messages = await this.client.getPrivateHistory(this.currentUser.id, id, 50, this.currentUser.id);
      } else {
        messages = await this.client.getGroupHistory(id, 50, this.currentUser.id);
      }
      if (!Array.isArray(messages)) return;
      for (const msg of messages) {
        if (msg.status === 'recalled') {
          this._appendSystemMsg('[消息已撤回]');
        } else {
          const sender = Number(msg.sender_id) === Number(this.currentUser.id)
            ? '你'
            : (msg.sender_name || '#' + msg.sender_id);
          const time = this._fmtTime(msg.created_at);
          const text = msg.file_id
            ? '[文件] ' + ((msg.file && msg.file.original_name) || msg.content)
            : msg.content;
          this._appendChatMsg(sender, text, time, Number(msg.sender_id) === Number(this.currentUser.id));
        }
      }
    } catch {}
  },

async _handleCommand(cmd) {
    const parts = cmd.slice(1).split(/\s+/);
    const command = parts[0].toLowerCase();

    switch (command) {
      case 'help': {
        this._appendSystemMsg('── 可用命令 ──────────────────────────────');
        const maxLen = this._commands.length ? Math.max(...this._commands.map(c => c.name.length)) : 0;
        for (const cmd of this._commands) {
          this._appendSystemMsg('  ' + cmd.name + ' '.repeat(Math.max(0, maxLen - cmd.name.length + 2)) + cmd.desc);
        }
        break;
      }

      case 'quit':
      case 'exit':
        this._exit();
        return;

      case 'friends':
        await this._refreshLists();
        this.currentTab = 'friends';
        this.contactIndex = 0;
        this._drawSidebar();
        this._appendSystemMsg('好友列表已刷新');
        this._drawInputBar();
        this._setCursorToInput();
        return;

      case 'groups':
        await this._refreshLists();
        this.currentTab = 'groups';
        this.contactIndex = 0;
        this._drawSidebar();
        this._appendSystemMsg('群聊列表已刷新');
        this._drawInputBar();
        this._setCursorToInput();
        return;

      case 'msg':
        if (parts.length < 2 || !parseInt(parts[1])) {
          this._appendSystemMsg('用法: /msg <好友ID>');
          break;
        }
        this.currentChatType = 'friend';
        this.currentChatId = parseInt(parts[1]);
        this.chatMessages = [];
        await this._loadChatHistory('friend', this.currentChatId);
        this._drawHeader();
        this._drawChatArea();
        break;

      case 'groupmsg':
        if (parts.length < 2 || !parseInt(parts[1])) {
          this._appendSystemMsg('用法: /groupmsg <群ID>');
          break;
        }
        this.currentChatType = 'group';
        this.currentChatId = parseInt(parts[1]);
        this.chatMessages = [];
        await this._loadChatHistory('group', this.currentChatId);
        this._drawHeader();
        this._drawChatArea();
        break;

      case 'online': {
        try {
          const res = await this.client.getOnlineUsers(this.currentUser.id);
          const users = Array.isArray(res) ? res : [];
          this._appendSystemMsg('--- 在线用户 ---');
          for (const u of users) {
            if (Number(u.id) !== Number(this.currentUser.id)) {
              this._appendSystemMsg('  #' + u.id + ' ' + u.username + ' (' + u.ip + ')');
            }
          }
        } catch { this._appendSystemMsg('获取失败'); }
        break;
      }

      case 'search':
        if (parts.length < 2) { this._appendSystemMsg('用法: /search <关键词>'); break; }
        await this._doSearch(parts.slice(1).join(' '));
        break;

      case 'add':
        if (parts.length < 2 || !parseInt(parts[1])) { this._appendSystemMsg('用法: /add <用户ID>'); break; }
        await this._doAddFriend(parseInt(parts[1]));
        break;

      case 'requests':
        await this._doShowRequests();
        break;

      case 'accept':
        if (parts.length < 2 || !parseInt(parts[1])) { this._appendSystemMsg('用法: /accept <用户ID>'); break; }
        await this._doAcceptFriend(parseInt(parts[1]));
        break;

      case 'block':
        if (parts.length < 2 || !parseInt(parts[1])) { this._appendSystemMsg('用法: /block <用户ID>'); break; }
        await this._doBlock(parseInt(parts[1]));
        break;

      case 'unblock':
        if (parts.length < 2 || !parseInt(parts[1])) { this._appendSystemMsg('用法: /unblock <用户ID>'); break; }
        await this._doUnblock(parseInt(parts[1]));
        break;

      case 'blocklist':
        await this._doShowBlocklist();
        break;

      case 'rename':
        if (parts.length < 2 || !parts[1].trim()) { this._appendSystemMsg('用法: /rename <新昵称>'); break; }
        await this._doRename(parts.slice(1).join(' '));
        break;

      case 'unfriend':
        if (parts.length < 2 || !parseInt(parts[1])) { this._appendSystemMsg('用法: /unfriend <用户ID>'); break; }
        await this._doUnfriend(parseInt(parts[1]));
        break;

      case 'send':
        if (parts.length < 2 || !parts[1].trim()) { this._appendSystemMsg('用法: /send <文件路径>'); break; }
        await this._doSendFile(parts.slice(1).join(' '));
        break;

      case 'create':
        if (parts.length < 2 || !parts[1].trim()) { this._appendSystemMsg('用法: /create <群名称>'); break; }
        await this._doCreateGroup(parts.slice(1).join(' '));
        break;

      case 'addmember':
        if (parts.length < 3 || !parseInt(parts[1]) || !parseInt(parts[2])) {
          this._appendSystemMsg('用法: /addmember <群ID> <用户ID>'); break;
        }
        await this._doAddGroupMember(parseInt(parts[1]), parseInt(parts[2]));
        break;

      case 'rmmember':
        if (parts.length < 3 || !parseInt(parts[1]) || !parseInt(parts[2])) {
          this._appendSystemMsg('用法: /rmmember <群ID> <用户ID>'); break;
        }
        await this._doRemoveGroupMember(parseInt(parts[1]), parseInt(parts[2]));
        break;

      case 'mute':
        if (parts.length < 2 || !parseInt(parts[1])) { this._appendSystemMsg('用法: /mute <群ID>'); break; }
        await this._doToggleMute(parseInt(parts[1]));
        break;

      case 'announce':
        if (parts.length < 3) { this._appendSystemMsg('用法: /announce <群ID> <公告内容>'); break; }
        await this._doSetAnnouncement(parseInt(parts[1]), parts.slice(2).join(' '));
        break;

      case 'deletegroup':
        if (parts.length < 2 || !parseInt(parts[1])) { this._appendSystemMsg('用法: /deletegroup <群ID>'); break; }
        await this._doDeleteGroup(parseInt(parts[1]));
        break;

      case 'transfer':
        if (parts.length < 3 || !parseInt(parts[1]) || !parseInt(parts[2])) {
          this._appendSystemMsg('用法: /transfer <群ID> <用户ID>'); break;
        }
        await this._doTransferAdmin(parseInt(parts[1]), parseInt(parts[2]));
        break;

      case 'leave':
        if (parts.length < 2 || !parseInt(parts[1])) {
          this._appendSystemMsg('用法: /leave <群ID>'); break;
        }
        await this._doLeaveGroup(parseInt(parts[1]));
        break;

      case 'ai':
        await this._showAiView();
        break;

      case 'info':
        if (parts.length < 2 || !parseInt(parts[1])) { this._appendSystemMsg('用法: /info <用户ID或群ID>'); break; }
        await this._doShowInfo(parseInt(parts[1]));
        break;

      case 'recall':
        if (parts.length < 2 || !parseInt(parts[1])) { this._appendSystemMsg('用法: /recall <消息ID>'); break; }
        this.client.recall(parseInt(parts[1]));
        this._appendSystemMsg('撤回请求已发送');
        break;

      default:
        this._appendSystemMsg('未知命令: ' + cmd + ' (输入 /help 查看帮助)');
    }

    this._drawInputBar();
    this._setCursorToInput();
  },

async _doSearch(query) {
    try {
      const results = await this.client.searchUsers(query, this.currentUser.id);
      if (!Array.isArray(results) || results.length === 0) { this._appendSystemMsg('未找到匹配的用户'); return; }
      this._appendSystemMsg('--- 搜索结果 ---');
      for (const u of results) {
        this._appendSystemMsg('  #' + u.id + ' ' + u.username + ' (' + u.ip + ')');
      }
    } catch { this._appendSystemMsg('搜索失败'); }
  },

async _doAddFriend(friendId) {
    try {
      const result = await this.client.addFriend(this.currentUser.id, friendId);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg('好友请求已发送');
    } catch { this._appendSystemMsg('发送失败'); }
  },

async _refreshLists() {
    try { this.friends = await this.client.getFriends(this.currentUser.id); } catch { this.friends = []; }
    try { this.groups = await this.client.getGroups(this.currentUser.id); } catch { this.groups = []; }
  },

async _doShowRequests() {
    try {
      const requests = await this.client.getPendingRequests(this.currentUser.id);
      if (!Array.isArray(requests) || requests.length === 0) { this._appendSystemMsg('暂无好友请求'); this._refreshPendingCount(); return; }
      this._appendSystemMsg('--- 好友请求 (' + requests.length + ') ---');
      for (const r of requests) {
        this._appendSystemMsg('  #' + r.id + ' ' + r.username + ' (' + r.ip + ')  /accept ' + r.id);
      }
      this._refreshPendingCount();
    } catch { this._appendSystemMsg('获取失败'); }
  },

async _doAcceptFriend(friendId) {
    try {
      const result = await this.client.acceptFriend(this.currentUser.id, friendId);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg('已接受好友请求');
      try { this.friends = await this.client.getFriends(this.currentUser.id); } catch {}
      this._refreshPendingCount();
      this._drawSidebar();
    } catch { this._appendSystemMsg('操作失败'); }
  },

async _doBlock(userId) {
    try {
      const result = await this.client.blockUser(this.currentUser.id, userId);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg('已拉黑用户 #' + userId);
    } catch { this._appendSystemMsg('操作失败'); }
  },

async _doUnblock(userId) {
    try {
      const result = await this.client.unblockUser(this.currentUser.id, userId);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg('已取消拉黑 #' + userId);
    } catch { this._appendSystemMsg('操作失败'); }
  },

async _doShowBlocklist() {
    try {
      const blocked = await this.client.getBlockedUsers(this.currentUser.id);
      if (!Array.isArray(blocked) || blocked.length === 0) { this._appendSystemMsg('黑名单为空'); return; }
      this._appendSystemMsg('--- 黑名单 (' + blocked.length + ') ---');
      for (const b of blocked) {
        this._appendSystemMsg('  #' + b.id + ' ' + b.username + ' (' + (b.ip || '') + ')  输入 /unblock ' + b.id + ' 取消拉黑');
      }
    } catch { this._appendSystemMsg('获取失败'); }
  },

async _doRename(newName) {
    try {
      const result = await this.client.updateUsername(this.currentUser.id, newName);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this.currentUser = result;
      this.client.user = result;
      this._appendSystemMsg('昵称已修改为: ' + result.username);
      this._drawHeader();
    } catch { this._appendSystemMsg('修改失败'); }
  },

async _doUnfriend(userId) {
    try {
      const result = await this.client.deleteFriend(this.currentUser.id, userId);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg('已删除好友 #' + userId);
      if (this.currentChatType === 'friend' && Number(this.currentChatId) === Number(userId)) {
        this.currentChatType = null;
        this.currentChatId = null;
        this.chatMessages = [];
        this._drawHeader();
        this._drawChatArea();
      }
      try { this.friends = await this.client.getFriends(this.currentUser.id); } catch {}
      this._drawSidebar();
    } catch { this._appendSystemMsg('操作失败'); }
  },

async _doSendFile(filePath) {
    if (!this.currentChatType || !this.currentChatId) {
      this._appendSystemMsg('请先选择聊天对象再发送文件');
      return;
    }

    const ALLOWED_EXTS = ['.md', '.txt', '.jpg', '.jpeg', '.png', '.bmp', '.wav', '.mp3', '.mp4'];
    const ext = path.extname(filePath).toLowerCase();
    if (!ALLOWED_EXTS.includes(ext)) {
      this._appendSystemMsg('不支持的文件格式: ' + (ext || '(无扩展名)') + ' (支持: ' + ALLOWED_EXTS.join(' ') + ')');
      return;
    }

    let stat;
    try {
      stat = fs.statSync(filePath);
      if (!stat.isFile()) { this._appendSystemMsg('不是文件: ' + filePath); return; }
    } catch {
      this._appendSystemMsg('文件不存在: ' + filePath);
      return;
    }

    if (stat.size > 100 * 1024 * 1024) {
      this._appendSystemMsg('文件过大，上限 100MB');
      return;
    }

    const fileName = path.basename(filePath);
    this._appendSystemMsg('正在上传 ' + fileName + ' (' + (stat.size / 1024).toFixed(1) + ' KB) ...');
    try {
      const result = await this.client.uploadFile(filePath, this.currentUser.id);
      if (result.error) { this._appendSystemMsg('上传失败: ' + result.error); return; }

      const data = { fileId: result.file.id };
      if (this.currentChatType === 'friend') {
        data.receiverId = this.currentChatId;
      } else {
        data.groupId = this.currentChatId;
      }

      const ok = this.client.sendFileMsg(data);
      if (!ok) {
        this._appendSystemMsg('文件已上传但发送失败：连接已断开，请等待自动重连');
        return;
      }
      this._appendSystemMsg('文件已发送: ' + result.file.original_name);
    } catch (err) {
      this._appendSystemMsg('上传失败: ' + (err.message || err));
    }
  },

async _doCreateGroup(name) {
    try {
      const result = await this.client.createGroup(name, this.currentUser.id, []);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg('群聊已创建: #' + result.group.id + ' ' + result.group.name);
      this._appendSystemMsg('使用 /addmember ' + result.group.id + ' <用户ID> 添加成员');
      try { this.groups = await this.client.getGroups(this.currentUser.id); } catch {}
      this._drawSidebar();
    } catch { this._appendSystemMsg('创建失败'); }
  },

async _doAddGroupMember(groupId, userId) {
    try {
      const result = await this.client.addGroupMember(groupId, userId, this.currentUser.id);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg('已添加成员');
      try { this.groups = await this.client.getGroups(this.currentUser.id); } catch {}
    } catch { this._appendSystemMsg('操作失败'); }
  },

async _doRemoveGroupMember(groupId, userId) {
    try {
      const result = await this.client.removeGroupMember(groupId, userId, this.currentUser.id);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg('已移除成员');
      try { this.groups = await this.client.getGroups(this.currentUser.id); } catch {}
    } catch { this._appendSystemMsg('操作失败'); }
  },

async _doToggleMute(groupId) {
    try {
      const result = await this.client.toggleMute(this.currentUser.id, groupId);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg(result.muted ? '免打扰已开启' : '免打扰已关闭');
    } catch { this._appendSystemMsg('操作失败'); }
  },

async _doSetAnnouncement(groupId, text) {
    try {
      const result = await this.client.setAnnouncement(groupId, this.currentUser.id, text);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg('公告已发布');
    } catch { this._appendSystemMsg('操作失败'); }
  },

async _doDeleteGroup(groupId) {
    try {
      const result = await this.client.deleteGroup(groupId, this.currentUser.id);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg('群聊已删除');
      if (this.currentChatType === 'group' && Number(this.currentChatId) === Number(groupId)) {
        this.currentChatType = null;
        this.currentChatId = null;
        this.chatMessages = [];
      }
      try { this.groups = await this.client.getGroups(this.currentUser.id); } catch {}
      this._drawSidebar();
      this._drawChatArea();
    } catch { this._appendSystemMsg('操作失败'); }
  },

async _doTransferAdmin(groupId, toUserId) {
    try {
      const result = await this.client.transferAdmin(groupId, this.currentUser.id, toUserId);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg('管理权限已转让');
      try { this.groups = await this.client.getGroups(this.currentUser.id); } catch {}
    } catch { this._appendSystemMsg('操作失败'); }
  },

async _doLeaveGroup(groupId) {
    try {
      const result = await this.client.leaveGroup(groupId, this.currentUser.id);
      if (result.error) { this._appendSystemMsg(result.error); return; }
      this._appendSystemMsg('已退出群聊 #' + groupId);
      if (this.currentChatType === 'group' && Number(this.currentChatId) === Number(groupId)) {
        this.currentChatType = null;
        this.currentChatId = null;
        this.chatMessages = [];
        this._drawHeader();
        this._drawChatArea();
      }
      try { this.groups = await this.client.getGroups(this.currentUser.id); } catch {}
      this._drawSidebar();
    } catch { this._appendSystemMsg('操作失败'); }
  },

async _doShowInfo(id) {
    try {
      const user = await this.client.getUser(id, this.currentUser.id);
      if (user && !user.error) {
        this._appendSystemMsg('--- 用户 #' + user.id + ' ---');
        this._appendSystemMsg('  昵称: ' + user.username);
        this._appendSystemMsg('  账号: ' + (user.ip || '--') + '-' + (user.ip_index || '?'));
        this._appendSystemMsg('  注册时间: ' + (user.created_at || '--'));
        return;
      }
    } catch {}

    try {
      const group = await this.client.getGroupInfo(id, this.currentUser.id);
      if (group && group.group && !group.error) {
        this._appendSystemMsg('--- 群聊 #' + group.group.id + ' ---');
        this._appendSystemMsg('  名称: ' + group.group.name);
        this._appendSystemMsg('  成员: ' + group.members.length + '人');
        this._appendSystemMsg('  公告: ' + (group.group.announcement || '暂无'));
        this._appendSystemMsg('  创建者: #' + group.group.creator_id);
        return;
      }
    } catch {}

    this._appendSystemMsg('未找到 ID=' + id);
  }
};
