module.exports = {
_setupWsHandlers() {
    this.client.on('new_private_msg', (data) => {
      if (!this._inMainScreen) return;
      const msg = data.message;
      const time = this._fmtTime(msg.created_at);
      const isCurrent = this.currentChatType === 'friend' &&
        (Number(msg.sender_id) === Number(this.currentChatId) || Number(msg.receiver_id) === Number(this.currentChatId));

      if (isCurrent) {
        const sender = Number(msg.sender_id) === Number(this.currentUser.id)
          ? '你' : (msg.sender_name || '#' + msg.sender_id);
        this._appendChatMsg(sender, msg.content, time, Number(msg.sender_id) === Number(this.currentUser.id));
      } else {
        this._appendSystemMsg('[私聊] ' + (msg.sender_name || '') + ': ' + msg.content);
      }
    });

    this.client.on('new_group_msg', (data) => {
      if (!this._inMainScreen) return;
      const msg = data.message;
      const time = this._fmtTime(msg.created_at);
      const isCurrent = this.currentChatType === 'group' && Number(this.currentChatId) === Number(msg.group_id);

      if (isCurrent) {
        const sender = Number(msg.sender_id) === Number(this.currentUser.id)
          ? '你' : (msg.sender_name || '#' + msg.sender_id);
        this._appendChatMsg(sender, msg.content, time, Number(msg.sender_id) === Number(this.currentUser.id));
      } else {
        this._appendSystemMsg('[群聊#' + msg.group_id + '] ' + (msg.sender_name || '') + ': ' + msg.content);
      }
    });

    this.client.on('msg_recalled', () => {
      if (!this._inMainScreen) return;
      this._appendSystemMsg('[消息已撤回]');
    });

    this.client.on('new_file_msg', (data) => {
      if (!this._inMainScreen) return;
      const msg = data.message;
      const time = this._fmtTime(msg.created_at);
      const isGroup = msg.type === 'group';
      const isCurrent = isGroup
        ? this.currentChatType === 'group' && Number(this.currentChatId) === Number(msg.group_id)
        : this.currentChatType === 'friend' &&
          (Number(msg.sender_id) === Number(this.currentChatId) || Number(msg.receiver_id) === Number(this.currentChatId));

      const fileName = (msg.file && msg.file.original_name) || msg.content;
      const sender = Number(msg.sender_id) === Number(this.currentUser.id)
        ? '你' : (msg.sender_name || '#' + msg.sender_id);

      if (isCurrent) {
        this._appendChatMsg(sender, '[文件] ' + fileName, time, Number(msg.sender_id) === Number(this.currentUser.id));
      } else {
        const prefix = isGroup ? '[群聊#' + msg.group_id + '] ' : '[私聊] ';
        this._appendSystemMsg(prefix + sender + ' 发送了文件: ' + fileName);
      }
    });

    this.client.on('mention', (data) => {
      if (!this._inMainScreen) return;
      const from = data.from ? data.from.username : '';
      this._appendSystemMsg('[有人@你] ' + from + ' 在群聊#' + data.groupId + ' 提到了你');
    });

    // F9：群成员/群删除实时通知
    this.client.on('group_added', async (data) => {
      if (!this._inMainScreen) return;
      const g = (data && data.group) || {};
      this._appendSystemMsg('[群聊] 你已被加入群聊 #' + g.id + ' ' + (g.name || ''));
      await this._refreshLists();
      this._drawSidebar();
    });

    this.client.on('group_updated', async (data) => {
      if (!this._inMainScreen) return;
      const g = (data && data.group) || {};
      this._appendSystemMsg('群聊信息已更新: #' + (g.id || '?') + ' ' + (g.name || ''));
      await this._refreshLists();
      if (this.currentChatType === 'group' && Number(this.currentChatId) === Number(g.id)) {
        this._drawHeader();
        this._drawChatArea();
      }
      this._drawSidebar();
    });

    this.client.on('group_removed', async (data) => {
      if (!this._inMainScreen) return;
      const gid = data && data.groupId;
      this._appendSystemMsg('⚠ 你已被移出群聊 #' + gid);
      if (this.currentChatType === 'group' && Number(this.currentChatId) === Number(gid)) {
        this.currentChatType = null;
        this.currentChatId = null;
        this.chatMessages = [];
        this._drawHeader();
        this._drawChatArea();
      }
      await this._refreshLists();
      this._drawSidebar();
    });

    this.client.on('group_deleted', async (data) => {
      if (!this._inMainScreen) return;
      const gid = data && data.groupId;
      this._appendSystemMsg('群聊「' + ((data && data.groupName) || ('#' + gid)) + '」已解散');
      if (this.currentChatType === 'group' && Number(this.currentChatId) === Number(gid)) {
        this.currentChatType = null;
        this.currentChatId = null;
        this.chatMessages = [];
        this._drawHeader();
        this._drawChatArea();
      }
      await this._refreshLists();
      this._drawSidebar();
    });

    this.client.on('ws_send_failed', () => {
      if (!this._inMainScreen) return;
      this._appendSystemMsg('发送失败：连接已断开，请等待自动重连');
    });

    // 被其他设备顶替登录：连接已关闭且不再重连
    this.client.on('kicked', () => {
      if (!this._inMainScreen) return;
      this._appendErrorMsg('⚠ 该账号已在其他设备登录，本连接已被关闭（按 Ctrl+C 退出后重新登录）');
    });

    // 断线重连成功：重新拉取当前对话历史，补偿断线期间错过的消息
    this.client.on('ws_open', () => {
      if (!this._inMainScreen) return;
      this._drawStatusBar();
      if (this.currentChatType && this.currentChatId) {
        this.chatMessages = [];
        this._loadChatHistory(this.currentChatType, this.currentChatId);
      }
    });

    // 服务器返回的业务错误（拉黑拒绝、非群成员、无效消息等）
    this.client.on('error', (data) => {
      if (!this._inMainScreen) return;
      this._appendErrorMsg('⚠ ' + ((data && data.message) || '服务器返回错误'));
    });

    this.client.on('friend_online', (data) => {
      this.onlineUsers.add(Number(data.userId));
      if (!this._inMainScreen) return;
      this._drawSidebar();
      this._drawStatusBar();
    });

    this.client.on('friend_offline', (data) => {
      this.onlineUsers.delete(Number(data.userId));
      if (!this._inMainScreen) return;
      this._drawSidebar();
      this._drawStatusBar();
    });

    this.client.on('online_users', (data) => {
      this.onlineUsers = new Set(data.userIds.map(Number));
      if (!this._inMainScreen) return;
      this._drawSidebar();
      this._drawStatusBar();
    });

    // OpenClaw 机器互联请求（实时提示，与好友请求同等级）
    this.client.on('openclaw_request', (data) => {
      if (!this._inMainScreen) return;
      const fromIp = (data && data.fromIp) || '';
      this._appendSystemMsg('📡 ' + fromIp + ' 请求互联 OpenClaw，按 R 查看并处理');
      if (this._uiMode === 'requests') this._showRequestsView();
    });

    this.client.on('openclaw_request_handled', (data) => {
      if (!this._inMainScreen) return;
      const targetIp = (data && data.targetIp) || '';
      const st = (data && data.status) || '';
      if (st === 'accepted') {
        this._appendSystemMsg('✓ 已确认与 ' + targetIp + ' 的 OpenClaw 互联（重启 gateway 后生效）');
      }
    });

    this.client.on('friend_request', () => {
      if (!this._inMainScreen) return;
      this.pendingRequests++;
      // 已在请求视图：刷新列表并重绘视图
      if (this._uiMode === 'requests') {
        this._showRequestsView();
        return;
      }
      this._drawStatusBar();
      this._appendSystemMsg('[收到好友请求] 输入 /requests 查看, /accept <ID> 接受');
    });

    this.client.on('request_handled', () => {
      if (!this._inMainScreen) return;
      this._refreshPendingCount();
      this._appendSystemMsg('[好友请求已处理]');
    });

    this.client.on('new_friend', async () => {
      if (!this._inMainScreen) return;
      try { this.friends = await this.client.getFriends(this.currentUser.id); } catch {}
      this._drawSidebar();
      this._refreshPendingCount();
      this._appendSystemMsg('[新好友已添加]');
    });

    // 好友关系被对方解除：实时提示并刷新列表
    this.client.on('friend_removed', (data) => {
      if (!this._inMainScreen) return;
      const who = (data && data.by && data.by.username) || (data && data.by && '#' + data.by.id) || '对方';
      this._appendErrorMsg('⚠ ' + who + ' 删除了好友关系');
      if (this.currentChatType === 'friend' && Number(this.currentChatId) === Number(data.by && data.by.id)) {
        this.currentChatType = null;
        this.currentChatId = null;
        this.chatMessages = [];
        this._drawHeader();
        this._drawChatArea();
      }
      this._refreshFriendsList();
    });

    this.client.on('ws_close', () => {
      if (!this._inMainScreen) return;
      this._drawStatusBar();
    });
  },

async _refreshFriendsList() {
    try { this.friends = await this.client.getFriends(this.currentUser.id); } catch {}
    try { this.groups = await this.client.getGroups(this.currentUser.id); } catch {}
    this._drawSidebar();
  }
};
