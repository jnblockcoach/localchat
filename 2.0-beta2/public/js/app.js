// 应用控制层：状态、事件绑定、业务流程、WS 事件处理
let currentUser = null;
let mentionState = null;
const MENTION_TTL = 30000;

window.APP = {
  _enterAppTimer: null,
  _aiStatus: null,
  _mentionMembers: null,
  _mentionMembersAt: 0,

  async init() {
    this.setupEventListeners();
    this.setupWebSocketHandlers();
    WS.connect();
    CACHE.checkVersion();
    this.loadExistingAccounts();
  },

  // ---------- 登录 ----------
  async loadExistingAccounts() {
    try {
      const users = await API.getUsersByIp();
      const container = UI.el('existing-accounts');
      if (!Array.isArray(users) || users.length === 0) return;
      container.innerHTML =
        '<div class="existing-accounts-label">本机已有账号（点击登录）：</div>' +
        users
          .map((u) => {
            const idLabel = u.is_ai ? u.display_id || `openclaw-${u.ip}-?` : `${u.ip}-${u.ip_index || '?'}`;
            return `<button class="existing-account-btn" data-user-id="${u.id}">
              <strong>#${u.id}</strong> ${UI.escapeHtml(u.username)}
              <span style="color:#888;font-size:12px">(${UI.escapeHtml(idLabel)})</span></button>`;
          })
          .join('');
      container.querySelectorAll('.existing-account-btn').forEach((btn) => {
        btn.addEventListener('click', () => this.loginWithExisting(Number(btn.dataset.userId)));
      });
    } catch {}
  },

  async loginWithExisting(id) {
    UI.el('login-info').textContent = '';
    const result = await API.login(id);
    if (result && !result.error) this.enterApp(result.user);
    else UI.el('login-info').textContent = result.error || '登录失败';
  },

  async login() {
    const input = UI.el('login-username');
    const username = input.value.trim();
    if (!username) {
      UI.el('login-info').textContent = '请输入昵称';
      return;
    }
    const result = await API.register(username);
    if (result.error) {
      UI.el('login-info').textContent = result.error;
      return;
    }
    const info = UI.el('new-user-id');
    info.style.display = 'block';
    info.innerHTML = `注册成功！你的账号是 <strong>${UI.escapeHtml(result.user.ip)}-${result.user.ip_index || '?'}</strong>（#${result.user.id}），请牢记此ID用于登录`;
    info.scrollIntoView({ behavior: 'smooth' });
    clearTimeout(this._enterAppTimer);
    this._enterAppTimer = setTimeout(() => this.enterApp(result.user), 3000);
  },

  async loginWithId() {
    UI.el('login-info').textContent = '';
    const input = UI.el('login-id');
    const id = parseInt(input.value.trim(), 10);
    if (!id) {
      UI.el('login-info').textContent = '请输入ID';
      return;
    }
    const result = await API.login(id);
    if (result.error) {
      UI.el('login-info').textContent = result.error;
      return;
    }
    input.value = '';
    this.enterApp(result.user);
  },

  async searchLogin() {
    const q = UI.el('login-search-name').value.trim();
    if (!q) {
      UI.el('login-info').textContent = '请输入昵称';
      return;
    }
    const results = await API.searchUsers(q);
    const container = UI.el('login-search-results');
    if (!Array.isArray(results) || results.length === 0) {
      container.innerHTML = '<div class="no-results" style="padding:8px 0">未找到匹配的账号</div>';
      return;
    }
    container.innerHTML = results
      .map(
        (u) => `
        <div class="search-result-item" style="cursor:pointer" data-user-id="${u.id}">
          <div class="search-result-info">
            <div class="search-result-name">${UI.escapeHtml(u.username)} <span style="color:#888;font-size:12px">#${u.id}</span></div>
            <div class="search-result-ip">IP: ${UI.escapeHtml(u.ip)}</div>
          </div>
          <button class="search-result-action">登录</button>
        </div>`
      )
      .join('');
    container.querySelectorAll('.search-result-item').forEach((el) => {
      el.addEventListener('click', () => this.loginWithExisting(Number(el.dataset.userId)));
    });
  },

  async enterApp(user) {
    clearTimeout(this._enterAppTimer);
    currentUser = user;
    CACHE.saveUser(user);

    UI.el('my-username').textContent = user.username;
    UI.el('my-ip').textContent = user.is_ai
      ? `AI: ${user.display_id || `openclaw-${user.ip}`}`
      : `IP: ${user.ip}${user.ip_index ? '-' + user.ip_index : ''}`;
    UI.el('my-avatar').textContent = user.username.charAt(0).toUpperCase();
    UI.hide('login-page');
    UI.show('app');

    WS.connect();
    WS.auth(currentUser.id);

    await this.refreshBlockedUsers();
    await this.refreshFriendList();
    await this.refreshGroupList();
    await this.refreshFriendRequestsBadge();
  },

  logout() {
    if (!confirm('确认退出登录？')) return;
    clearTimeout(this._enterAppTimer);
    WS.disconnect();
    if (currentUser) CACHE.clearUserCaches(currentUser.id);
    CACHE.clearUser();
    currentUser = null;

    UI.currentChat = null;
    UI.currentChatType = null;
    UI.currentTab = 'friends';
    UI.onlineUsers = new Set();
    UI.blockedUsers = new Set();
    UI._chatLoadToken++;
    UI._cachedText = {};
    UI._loadingText = new Set();
    this._mentionMembers = null;
    this._mentionMembersAt = 0;
    mentionState = null;

    UI.hide('app');
    UI.show('login-page');
    UI.hide('ai-modal');
    UI.hide('workspace-modal');
    UI.el('message-input').value = '';
    UI.el('file-input').value = '';
    UI.el('search-input').value = '';
    UI.el('add-friend-input').value = '';
    UI.el('add-friend-id-input').value = '';
    UI.el('group-name-input').value = '';
    UI.el('rename-input').value = '';
    UI.el('announcement-input').value = '';
    UI.el('message-input').disabled = false;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === 'friends');
    });
    UI.el('login-username').value = '';
    UI.el('login-id').value = '';
    UI.el('login-info').textContent = '';
    UI.el('new-user-id').style.display = 'none';
    UI.el('new-user-id').textContent = '';
    UI.el('login-search-results').innerHTML = '';
    UI.el('login-search-name').value = '';
    UI.el('messages').innerHTML = '';
    UI.el('sidebar-list').innerHTML = '';
    UI.el('chat-title').textContent = '选择一个好友或群聊开始聊天';
    UI.el('chat-members').textContent = '';
    this.loadExistingAccounts();
  },

  async renameUser() {
    const username = UI.el('rename-input').value.trim();
    if (!username) return alert('昵称不能为空');
    if (username === currentUser.username) return UI.hide('rename-modal');
    const result = await API.updateUsername(currentUser.id, username);
    if (result.error) return alert(result.error);
    currentUser = result;
    CACHE.saveUser(currentUser);
    UI.el('my-username').textContent = currentUser.username;
    UI.el('my-avatar').textContent = currentUser.username.charAt(0).toUpperCase();
    if (UI.currentTab === 'friends') await this.refreshFriendList();
    UI.hide('rename-modal');
  },

  showProfile() {
    const colors = ['#e94560', '#0f3460', '#4ade80', '#f59e0b', '#8b5cf6', '#06b6d4', '#f472b6', '#34d399'];
    const user = currentUser;
    const online = UI.onlineUsers.has(Number(user.id));
    UI.el('profile-content').innerHTML = `
      <div class="profile-avatar-large" style="background:${colors[user.id % colors.length]}">${UI.escapeHtml(user.username.charAt(0).toUpperCase())}</div>
      <div class="profile-field"><span class="profile-field-label">ID</span><span class="profile-field-value">#${user.id}</span></div>
      <div class="profile-field"><span class="profile-field-label">昵称</span><span class="profile-field-value">${UI.escapeHtml(user.username)}</span></div>
      <div class="profile-field"><span class="profile-field-label">${user.is_ai ? 'AI ID' : 'IP'}</span><span class="profile-field-value">${
        user.is_ai
          ? UI.escapeHtml(user.display_id || `openclaw-${user.ip}`)
          : UI.escapeHtml(user.ip) + (user.ip_index ? '-' + user.ip_index : '')
      }</span></div>
      <div class="profile-field"><span class="profile-field-label">状态</span><span class="profile-field-value" style="color:${online ? '#4ade80' : '#888'}">${online ? '在线' : '离线'}</span></div>
      <div class="profile-field"><span class="profile-field-label">注册时间</span><span class="profile-field-value">${UI.escapeHtml(user.created_at || '--')}</span></div>`;
    UI.show('profile-modal');
  },

  // ---------- 列表刷新 ----------
  async refreshFriendList() {
    if (!currentUser) return [];
    try {
      const friends = await API.getFriends(currentUser.id);
      if (UI.currentTab === 'friends') UI.renderSidebarList(friends, 'friend');
      return friends;
    } catch {
      return [];
    }
  },

  async refreshGroupList() {
    if (!currentUser) return [];
    try {
      const groups = await API.getGroups(currentUser.id);
      if (UI.currentTab === 'groups') UI.renderSidebarList(groups, 'group');
      return groups;
    } catch {
      return [];
    }
  },

  async refreshFriendRequestsBadge() {
    if (!currentUser) return;
    try {
      const requests = await API.getPendingRequests(currentUser.id);
      UI.showFriendRequestBadge(Array.isArray(requests) ? requests.length : 0);
    } catch {
      UI.showFriendRequestBadge(0);
    }
  },

  async refreshBlockedUsers() {
    if (!currentUser) return;
    try {
      const blocked = await API.getBlockedUsers(currentUser.id);
      UI.blockedUsers = new Set((blocked || []).map((b) => Number(b.id)));
    } catch {
      UI.blockedUsers = new Set();
    }
  },

  async switchTab(tab) {
    UI.currentTab = tab;
    document.querySelectorAll('.tab-btn').forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tab));
    if (tab === 'friends') await this.refreshFriendList();
    else await this.refreshGroupList();
  },

  async searchUsers() {
    const q = UI.el('search-input').value.trim();
    if (!q) return;
    const results = await API.searchUsers(q, currentUser.id);
    if (results.error) return alert(results.error);
    UI.showSearchResults(results);
  },

  // ---------- 好友 ----------
  async addFriend(friendId) {
    const result = await API.addFriend(currentUser.id, friendId);
    if (result.error) return alert(result.error);
    alert('好友请求已发送');
    await this.refreshFriendList();
  },

  async addFriendById() {
    const input = UI.el('add-friend-id-input');
    const friendId = parseInt(input.value.trim(), 10);
    if (!friendId) return alert('请输入有效的ID');
    if (friendId === currentUser.id) return alert('不能添加自己为好友');
    await this.addFriend(friendId);
    input.value = '';
  },

  async acceptFriend(friendId) {
    const result = await API.acceptFriend(currentUser.id, friendId);
    if (result.error) return alert(result.error);
    alert('已接受好友请求');
    UI.hide('friend-requests-modal');
    await this.refreshFriendRequestsBadge();
    await this.refreshFriendList();
  },

  async deleteFriend(friendId) {
    if (!confirm(`确定删除好友 #${friendId} 吗？`)) return;
    const result = await API.deleteFriend(currentUser.id, friendId);
    if (result.error) return alert(result.error);
    if (UI.currentChatType === 'friend' && Number(UI.currentChat) === Number(friendId)) this.resetChatView();
    await this.refreshFriendList();
    alert('已删除好友');
  },

  async toggleBlock(friendId) {
    const blocked = UI.blockedUsers.has(Number(friendId));
    const result = blocked
      ? await API.unblockUser(currentUser.id, friendId)
      : await API.blockUser(currentUser.id, friendId);
    if (result && result.error) return alert(result.error);
    if (blocked) UI.blockedUsers.delete(Number(friendId));
    else UI.blockedUsers.add(Number(friendId));
    UI.updateBlockButton(friendId, !blocked);
  },

  // ---------- 群聊 ----------
  async createGroup() {
    const name = UI.el('group-name-input').value.trim();
    if (!name) return alert('请输入群名称');
    const memberIds = Array.from(
      document.querySelectorAll('#group-member-list input[type="checkbox"]:checked')
    ).map((cb) => parseInt(cb.value, 10));
    const result = await API.createGroup(name, currentUser.id, memberIds);
    if (result.error) return alert(result.error);
    alert('群聊创建成功');
    UI.hide('create-group-modal');
    UI.el('group-name-input').value = '';
    await this.refreshGroupList();
    UI.selectChat('group', result.group.id);
  },

  async showAddGroupMember(groupId) {
    const members = await API.getGroupMembers(groupId, currentUser.id);
    if (members.error) return alert(members.error);
    const memberIds = new Set(members.map((m) => Number(m.id)));
    const friends = await API.getFriends(currentUser.id);
    const available = (friends || []).filter((f) => !memberIds.has(Number(f.id)));
    const body = UI.el('add-group-member-body');
    if (available.length === 0) {
      body.innerHTML = '<div class="no-results">没有可添加的好友</div>';
    } else {
      body.innerHTML = available
        .map(
          (f) => `
          <div class="friend-request-item">
            <div class="friend-request-info">
              <div class="search-result-name">${UI.escapeHtml(f.username)}</div>
              <div class="search-result-ip">IP: ${UI.escapeHtml(f.ip)}</div>
            </div>
            <button class="friend-request-action accept" onclick="APP.addGroupMember(${groupId}, ${f.id})">添加</button>
          </div>`
        )
        .join('');
    }
    UI.show('add-group-member-modal');
  },

  async addGroupMember(groupId, userId) {
    const result = await API.addGroupMember(groupId, userId, currentUser.id);
    if (result.error) return alert(result.error);
    UI.hide('add-group-member-modal');
    this.clearMentionCache();
    UI.selectChat('group', groupId);
  },

  async showRemoveGroupMember(groupId) {
    const data = await API.getGroupInfo(groupId, currentUser.id);
    if (data.error) return alert(data.error);
    const body = UI.el('remove-group-member-body');
    body.innerHTML =
      data.members
        .filter((m) => Number(m.id) !== Number(currentUser.id))
        .map(
          (m) => `
          <div class="friend-request-item">
            <div class="friend-request-info">
              <div class="search-result-name">${UI.escapeHtml(m.username)}</div>
              <div class="search-result-ip">${UI.escapeHtml(m.ip || '')}</div>
            </div>
            <button class="friend-request-action accept" style="background:#e94560" onclick="APP.removeGroupMember(${groupId}, ${m.id})">移除</button>
          </div>`
        )
        .join('') || '<div class="no-results">没有可移除的成员</div>';
    UI.show('remove-group-member-modal');
  },

  async removeGroupMember(groupId, userId) {
    if (!confirm('确认移除该成员？')) return;
    const result = await API.removeGroupMember(groupId, userId, currentUser.id);
    if (result.error) return alert(result.error);
    UI.hide('remove-group-member-modal');
    this.clearMentionCache();
    UI.selectChat('group', groupId);
  },

  async showAnnouncement(groupId) {
    const data = await API.getGroupInfo(groupId, currentUser.id);
    if (data.error) return alert(data.error);
    const announcement = data.group.announcement || '暂无公告';
    UI.el('announcement-display').innerHTML = `<div class="announcement-text">${UI.escapeHtml(announcement).replace(/\n/g, '<br>')}</div>`;
    const isCreator = Number(data.group.creator_id) === Number(currentUser.id);
    const editArea = UI.el('announcement-edit-area');
    if (isCreator) {
      editArea.classList.remove('hidden');
      UI.el('announcement-input').value = data.group.announcement || '';
    } else {
      editArea.classList.add('hidden');
    }
    UI.el('confirm-announcement').onclick = async () => {
      const text = UI.el('announcement-input').value.trim();
      const result = await API.setAnnouncement(groupId, currentUser.id, text);
      if (result.error) return alert(result.error);
      alert('公告已发布');
      UI.hide('announcement-modal');
      if (UI.currentChatType === 'group' && Number(UI.currentChat) === Number(groupId)) {
        UI.loadChatView('group', groupId);
      }
    };
    UI.show('announcement-modal');
  },

  async showTransferAdmin(groupId) {
    const data = await API.getGroupInfo(groupId, currentUser.id);
    if (data.error) return alert(data.error);
    const members = data.members.filter((m) => Number(m.id) !== Number(currentUser.id));
    const body = UI.el('transfer-admin-body');
    body.innerHTML =
      members
        .map(
          (m) => `
          <div class="friend-request-item">
            <div class="friend-request-info">
              <div class="search-result-name">${UI.escapeHtml(m.username)}</div>
              <div class="search-result-ip">${UI.escapeHtml(m.ip || '')}</div>
            </div>
            <button class="friend-request-action accept" onclick="APP.confirmTransferAdmin(${groupId}, ${m.id})">转让</button>
          </div>`
        )
        .join('') || '<div class="no-results">没有可转让的成员</div>';
    UI.show('transfer-admin-modal');
  },

  async confirmTransferAdmin(groupId, toUserId) {
    if (!confirm('确认将管理员权限转让给该成员？转让后你将变为普通成员。')) return;
    const result = await API.transferAdmin(groupId, currentUser.id, toUserId);
    if (result.error) return alert(result.error);
    alert('管理员权限已转让');
    UI.hide('transfer-admin-modal');
    UI.selectChat('group', groupId);
  },

  async toggleMute(groupId) {
    const result = await API.toggleMute(currentUser.id, groupId);
    if (result.error) return alert(result.error);
    const btn = document.querySelector(`.mute-btn[data-group-id="${groupId}"]`);
    if (btn) {
      btn.textContent = result.muted ? '取消免打扰' : '免打扰';
      btn.classList.toggle('muted', result.muted);
    }
    alert(result.muted ? '已开启免打扰' : '已取消免打扰');
  },

  async deleteGroup(groupId) {
    if (!confirm('确定删除此群聊？此操作不可撤销，所有消息将被清除！')) return;
    const result = await API.deleteGroup(groupId, currentUser.id);
    if (result.error) return alert(result.error);
    alert('群聊已删除');
    if (UI.currentChatType === 'group' && Number(UI.currentChat) === Number(groupId)) this.resetChatView();
    await this.refreshGroupList();
  },

  async leaveGroup(groupId) {
    if (!confirm('确定退出该群聊？')) return;
    const result = await API.leaveGroup(groupId, currentUser.id);
    if (result.error) return alert(result.error);
    if (UI.currentChatType === 'group' && Number(UI.currentChat) === Number(groupId)) this.resetChatView();
    await this.refreshGroupList();
    alert('已退出群聊');
  },

  // ---------- 消息 ----------
  sendMessage() {
    const input = UI.el('message-input');
    const content = input.value.trim();
    if (!content) return;
    if (!UI.currentChatType || !UI.currentChat) return alert('请先选择一个好友或群聊');
    const sent = UI.currentChatType === 'friend'
      ? WS.sendPrivateMsg(UI.currentChat, content)
      : WS.sendGroupMsg(UI.currentChat, content);
    if (!sent) return;
    input.value = '';
    input.focus();
  },

  async handleFileSelect(event) {
    const file = event.target.files[0];
    if (!file) return;
    event.target.value = '';
    if (!UI.currentChatType || !UI.currentChat) return alert('请先选择一个好友或群聊');
    const uid = currentUser && currentUser.id;
    if (!uid) return alert('请先登录');

    if (!WS.isOpen()) return alert('连接已断开，请等待重连后再发送文件');
    const chatType = UI.currentChatType;
    const chatId = UI.currentChat;
    const result = await API.uploadFile(file, uid);
    if (result.error) return alert(result.error);

    const data = { fileId: result.file.id };
    if (chatType === 'friend') data.receiverId = chatId;
    else data.groupId = chatId;
    WS.sendFileMsg(data);
  },

  recallMessage(messageId) {
    if (!confirm('确认撤回该消息？')) return;
    WS.recall(messageId);
  },

  // ---------- @ 提及 ----------
  handleMentionInput() {
    if (UI.currentChatType !== 'group') return this.hideMention();
    const input = UI.el('message-input');
    const pos = input.selectionStart;
    const text = input.value.slice(0, pos);
    const at = text.lastIndexOf('@');
    if (at === -1 || (at > 0 && text[at - 1] !== ' ' && text[at - 1] !== '\n')) return this.hideMention();
    const query = text.slice(at + 1);
    if (!query || query.includes(' ') || query.includes('\n')) return this.hideMention();
    this.showMention(query);
  },

  async showMention(query) {
    const groupId = UI.currentChat;
    if (!groupId) return;
    let members = this._mentionMembers;
    if (!members || Date.now() - this._mentionMembersAt > MENTION_TTL) {
      const data = await API.getGroupInfo(groupId, currentUser.id);
      if (data.error) return;
      members = data.members.filter((m) => Number(m.id) !== Number(currentUser.id));
      this._mentionMembers = members;
      this._mentionMembersAt = Date.now();
    }
    const filtered = members.filter((m) => m.username.toLowerCase().includes(query.toLowerCase()));
    if (filtered.length === 0) return this.hideMention();

    const colors = ['#e94560', '#0f3460', '#4ade80', '#f59e0b', '#8b5cf6', '#06b6d4', '#f472b6', '#34d399'];
    const dropdown = UI.el('mention-dropdown');
    dropdown.innerHTML = filtered
      .map(
        (m, i) => `
        <div class="mention-item ${i === 0 ? 'active' : ''}" data-userid="${m.id}" data-username="${UI.escapeHtml(m.username)}">
          <span class="mention-item-avatar" style="background:${colors[Number(m.id) % colors.length]}">${UI.escapeHtml(m.username.charAt(0).toUpperCase())}</span>
          <span>${UI.escapeHtml(m.username)}</span>
        </div>`
      )
      .join('');
    dropdown.classList.remove('hidden');
    mentionState = { query, filtered, index: 0 };
  },

  hideMention() {
    mentionState = null;
    UI.el('mention-dropdown').classList.add('hidden');
  },

  moveMention(dir) {
    if (!mentionState) return;
    const items = UI.el('mention-dropdown').querySelectorAll('.mention-item');
    if (items.length === 0) return;
    items[mentionState.index].classList.remove('active');
    mentionState.index = (mentionState.index + dir + items.length) % items.length;
    items[mentionState.index].classList.add('active');
    items[mentionState.index].scrollIntoView({ block: 'nearest' });
  },

  selectMention() {
    if (!mentionState) return;
    const item = UI.el('mention-dropdown').querySelector('.mention-item.active');
    if (!item) return this.hideMention();
    const username = item.dataset.username;
    const input = UI.el('message-input');
    const pos = input.selectionStart;
    const text = input.value;
    const at = text.lastIndexOf('@', pos);
    if (at === -1) return this.hideMention();
    const before = text.slice(0, at);
    const after = text.slice(pos);
    input.value = `${before}@${username} ${after}`;
    const newPos = (before + '@' + username + ' ').length;
    input.setSelectionRange(newPos, newPos);
    input.focus();
    this.hideMention();
  },

  clearMentionCache() {
    this._mentionMembers = null;
    this._mentionMembersAt = 0;
  },

  // ---------- AI ----------
  async aiSetup() {
    const status = await API.getAiStatus(currentUser ? currentUser.id : null);
    if (!status || status.error) {
      const body = UI.el('ai-modal-body');
      body.innerHTML = `<div style="color:#e94560;margin-bottom:10px">${UI.escapeHtml(status ? status.error : '无法连接服务器')}</div>
        <div style="color:#888;margin-bottom:10px;font-size:12px">请先在好友列表中添加 AI 助理为好友后重试</div>
        <button class="modal-btn" id="ai-retry-btn">重新检查</button>`;
      UI.el('ai-retry-btn').addEventListener('click', () => this.aiSetup());
      UI.show('ai-modal');
      return;
    }

    this._aiStatus = status;
    const openclaw = status.openclaw || {};
    const account = status.account || null;
    let html = `<div style="margin-bottom:10px">本机 OpenClaw：<strong style="color:${openclaw.running ? '#4ade80' : '#e94560'}">${openclaw.running ? '● 运行中' : '○ 未检测到'}</strong></div>`;
    if (account) {
      const label = account.display_id || `openclaw-${account.ip}-?`;
      html += `<div style="margin-bottom:14px">已注册 AI 助理：<strong>${UI.escapeHtml(account.username)}</strong> <span style="color:#888">(${UI.escapeHtml(label)})</span></div>
        <button class="modal-btn" id="ai-workspace-btn">📂 查看 AI Workspace</button>`;
    } else if (openclaw.running) {
      html += `<div style="margin-bottom:14px;color:#888">尚未注册 AI 助理</div>
        <button class="modal-btn" id="ai-register-btn">➕ 注册 AI 助理</button>`;
    } else {
      html += '<div style="color:#e94560">请先在本机启动 OpenClaw gateway，再注册 AI 助理</div>';
    }
    html += `<div style="border-top:1px solid rgba(255,255,255,0.1);margin-top:14px;padding-top:12px">
      <div style="margin-bottom:8px;font-weight:bold">机器互联 OpenClaw</div>
      <div style="display:flex;gap:6px;margin-bottom:8px">
        <input id="ai-peer-ip" placeholder="目标机器 IP" style="flex:1;padding:6px;border-radius:4px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.3);color:#eee" />
      </div>
      <div style="display:flex;gap:6px;margin-bottom:8px">
        <input id="ai-peer-token" type="password" placeholder="目标 Gateway Token（可留空）" style="flex:1;padding:6px;border-radius:4px;border:1px solid rgba(255,255,255,0.2);background:rgba(0,0,0,0.3);color:#eee" />
        <button class="search-result-action" id="ai-peer-btn">发起互联</button>
      </div>
      <div id="ai-peer-list" style="font-size:12px;color:#888"></div>
    </div>`;
    UI.el('ai-modal-body').innerHTML = html;

    const registerBtn = document.getElementById('ai-register-btn');
    if (registerBtn) {
      registerBtn.addEventListener('click', async () => {
        const name = prompt('请输入 AI 助理名称：', 'AI助手');
        if (!name || !name.trim()) return;
        const result = await API.registerAi(name.trim(), currentUser ? currentUser.id : null);
        if (result.error) return alert(result.error);
        alert(`AI 助理已注册：${result.user.username}，已自动添加为好友`);
        await this.refreshFriendList();
        this.aiSetup();
      });
    }
    const workspaceBtn = document.getElementById('ai-workspace-btn');
    if (workspaceBtn) workspaceBtn.addEventListener('click', () => this.showAiWorkspace());

    const peerBtn = document.getElementById('ai-peer-btn');
    const peerIp = document.getElementById('ai-peer-ip');
    const peerToken = document.getElementById('ai-peer-token');
    if (peerBtn && peerIp) {
      peerBtn.addEventListener('click', async () => {
        const ip = peerIp.value.trim();
        if (!ip) return alert('请输入目标机器 IP');
        const result = await API.interconnectOpenClaw(ip, peerToken ? peerToken.value.trim() || undefined : undefined);
        if (result.error) return alert(result.error);
        alert(result.message || '请求已发送');
        this.aiSetup();
      });
      this.renderAiPeers();
    }
    UI.show('ai-modal');
  },

  async renderAiPeers() {
    const list = document.getElementById('ai-peer-list');
    if (!list) return;
    const res = await API.getAiPeers(currentUser ? currentUser.id : null);
    if (res && res.error) {
      list.textContent = `互联信息获取失败: ${res.error}`;
      return;
    }
    const peers = (res && res.peers) || [];
    if (peers.length === 0) {
      list.textContent = '暂无互联';
      return;
    }
    list.innerHTML = peers
      .map((p) => {
        const label =
          p.status === 'accepted'
            ? '<span style="color:#4ade80">● 已互联（对方 OpenClaw 已接入）</span>'
            : '<span style="color:#f59e0b">○ 等待对方确认</span>';
        const btn =
          p.status === 'accepted'
            ? ` <button class="search-result-action" data-peer-del="${UI.escapeHtml(p.ip)}" style="margin-left:8px">断开</button>`
            : '';
        return `<div style="margin-bottom:4px">📡 ${UI.escapeHtml(p.ip)} ${label}${btn}</div>`;
      })
      .join('');
    list.querySelectorAll('[data-peer-del]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res2 = await API.disconnectAiPeer(btn.dataset.peerDel, currentUser.id);
        alert(res2.error ? res2.error : res2.message || '已断开互联');
        this.renderAiPeers();
      });
    });
  },

  async showAiWorkspace() {
    const list = UI.el('workspace-file-list');
    const content = UI.el('workspace-file-content');
    list.innerHTML = '加载中...';
    content.textContent = '';
    const data = await API.getAiWorkspace(null, currentUser ? currentUser.id : null);
    if (!data || !data.files) {
      list.innerHTML = '<div class="no-results">无法读取 Workspace</div>';
      UI.show('workspace-modal');
      return;
    }
    if (data.error) {
      list.innerHTML = `<div class="no-results">${UI.escapeHtml(data.error)}</div>`;
    } else if (data.files.length === 0) {
      list.innerHTML = '<div class="no-results">Workspace 为空</div>';
    } else {
      list.innerHTML = data.files
        .map(
          (f) =>
            `<button class="search-result-action" style="display:block;width:100%;margin-bottom:6px" data-ws-file="${UI.escapeHtml(f.name)}">${UI.escapeHtml(f.name)} <span style="color:#888;font-size:11px">${(f.size / 1024).toFixed(1)}KB</span></button>`
        )
        .join('');
      list.querySelectorAll('[data-ws-file]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          content.textContent = '加载中...（本机 OpenClaw workspace）';
          const res = await API.getAiWorkspace(btn.dataset.wsFile, currentUser ? currentUser.id : null);
          content.textContent = res.error ? res.error : res.content;
        });
      });
    }
    UI.show('workspace-modal');
  },

  async showOnlineHosts() {
    const users = await API.getOnlineUsers(currentUser.id);
    const body = UI.el('online-hosts-body');
    if (!Array.isArray(users)) {
      body.innerHTML = '<div class="no-results">获取在线用户失败</div>';
      return UI.show('online-hosts-modal');
    }
    const online = users.filter((u) => Number(u.id) !== Number(currentUser.id));
    if (online.length === 0) {
      body.innerHTML = '<div class="no-results">暂无其他在线用户</div>';
      return UI.show('online-hosts-modal');
    }
    const friends = await API.getFriends(currentUser.id);
    const friendIds = new Set((friends || []).map((f) => Number(f.id)));
    body.innerHTML = online
      .map((u) => {
        const isFriend = friendIds.has(Number(u.id));
        return `
          <div class="online-host-item">
            <div style="display:flex;align-items:center;gap:10px">
              <div class="online-host-dot"></div>
              <div><div><strong>#${u.id}</strong> ${UI.escapeHtml(u.username)}</div>
                <div style="font-size:12px;color:#888">${UI.escapeHtml(u.ip)}</div></div>
            </div>
            ${isFriend ? '<span style="font-size:12px;color:#888">已是好友</span>' : `<button class="search-result-action" onclick="APP.addFriend(${u.id})">添加好友</button>`}
          </div>`;
      })
      .join('');
    UI.show('online-hosts-modal');
  },

  clearLocalCache() {
    if (!confirm('确定清除所有本地缓存？这将清除所有聊天记录缓存。')) return;
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('chat_cache_')) keys.push(key);
    }
    keys.forEach((key) => localStorage.removeItem(key));
    alert(`已清除 ${keys.length} 个本地缓存`);
    UI.el('messages').innerHTML = '<div class="no-chat-selected"><p>缓存已清除，加载中...</p></div>';
    if (UI.currentChatType && UI.currentChat) UI.loadChatView(UI.currentChatType, UI.currentChat);
  },

  // ---------- 通用 ----------
  showToast(message) {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;top:60px;left:50%;transform:translateX(-50%);padding:10px 24px;background:#e94560;color:#fff;border-radius:6px;font-size:14px;z-index:9999;box-shadow:0 4px 12px rgba(0,0,0,0.3)';
    el.textContent = message;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 4000);
  },

  resetChatView() {
    UI.currentChat = null;
    UI.currentChatType = null;
    UI.el('messages').innerHTML = '<div class="no-chat-selected"><p>选择一个好友或群聊开始聊天</p></div>';
    UI.el('chat-title').textContent = '选择一个好友或群聊开始聊天';
    UI.el('chat-members').textContent = '';
    UI.el('chat-input-area').classList.add('hidden');
  },

  // ---------- 事件绑定 ----------
  setupEventListeners() {
    const el = UI.el.bind(UI);

    el('login-btn').addEventListener('click', () => this.login());
    el('login-username').addEventListener('keydown', (e) => e.key === 'Enter' && this.login());
    el('login-id-btn').addEventListener('click', () => this.loginWithId());
    el('login-id').addEventListener('keydown', (e) => e.key === 'Enter' && this.loginWithId());
    el('login-search-btn').addEventListener('click', () => this.searchLogin());
    el('login-search-name').addEventListener('keydown', (e) => e.key === 'Enter' && this.searchLogin());

    el('my-username').addEventListener('click', () => {
      el('rename-input').value = currentUser.username;
      UI.show('rename-modal');
      setTimeout(() => el('rename-input').focus(), 100);
    });
    el('my-avatar').addEventListener('click', () => this.showProfile());
    el('confirm-rename').addEventListener('click', () => this.renameUser());
    el('rename-input').addEventListener('keydown', (e) => e.key === 'Enter' && this.renameUser());
    el('logout-btn').addEventListener('click', () => this.logout());

    el('file-btn').addEventListener('click', () => el('file-input').click());
    el('file-input').addEventListener('change', (e) => this.handleFileSelect(e));
    el('send-btn').addEventListener('click', () => this.sendMessage());

    el('message-input').addEventListener('keydown', (e) => {
      if (mentionState && e.key === 'Enter') return (e.preventDefault(), this.selectMention());
      if (mentionState && e.key === 'ArrowDown') return (e.preventDefault(), this.moveMention(1));
      if (mentionState && e.key === 'ArrowUp') return (e.preventDefault(), this.moveMention(-1));
      if (mentionState && (e.key === 'Escape' || e.key === 'Backspace')) {
        this.hideMention();
        if (e.key === 'Escape') e.preventDefault();
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        this.sendMessage();
      }
    });
    el('message-input').addEventListener('input', () => this.handleMentionInput());

    el('search-btn').addEventListener('click', () => this.searchUsers());
    el('search-input').addEventListener('keydown', (e) => e.key === 'Enter' && this.searchUsers());

    el('add-friend-btn').addEventListener('click', () => {
      el('add-friend-input').value = '';
      el('add-friend-id-input').value = '';
      el('add-friend-results').innerHTML = '';
      UI.show('add-friend-modal');
    });
    el('add-friend-id-btn').addEventListener('click', () => this.addFriendById());
    el('add-friend-id-input').addEventListener('keydown', (e) => e.key === 'Enter' && this.addFriendById());
    el('add-friend-search-btn').addEventListener('click', async () => {
      const q = el('add-friend-input').value.trim();
      if (!q) return;
      const results = await API.searchUsers(q, currentUser.id);
      if (results.error) return alert(results.error);
      const filtered = results.filter((u) => Number(u.id) !== Number(currentUser.id));
      const byIp = {};
      for (const u of filtered) (byIp[u.ip] = byIp[u.ip] || []).push(u);
      const ips = Object.keys(byIp);
      if (ips.length === 0) {
        el('add-friend-results').innerHTML = '<div class="no-results">未找到匹配用户</div>';
        return;
      }
      let html = '';
      for (const ip of ips) {
        const accounts = byIp[ip];
        if (accounts.length === 1) {
          const u = accounts[0];
          html += `<div class="search-result-item">
            <div class="search-result-info"><div class="search-result-name">${UI.escapeHtml(u.username)}</div>
              <div class="search-result-ip">IP: ${UI.escapeHtml(u.ip)}</div></div>
            <button class="search-result-action" onclick="APP.addFriend(${u.id})">添加好友</button></div>`;
        } else {
          html += `<div class="search-result-ip-group"><div class="search-result-ip-header">IP: ${UI.escapeHtml(ip)} (${accounts.length}个账号)</div>`;
          for (const u of accounts) {
            html += `<div class="search-result-item search-result-sub-item">
              <div class="search-result-info"><div class="search-result-name">${UI.escapeHtml(u.username)}</div></div>
              <button class="search-result-action" onclick="APP.addFriend(${u.id})">添加好友</button></div>`;
          }
          html += '</div>';
        }
      }
      el('add-friend-results').innerHTML = html;
    });

    el('online-hosts-btn').addEventListener('click', () => this.showOnlineHosts());
    el('ai-setup-btn').addEventListener('click', () => this.aiSetup());
    el('create-group-btn').addEventListener('click', async () => {
      const friends = await API.getFriends(currentUser.id);
      if (friends.error) return alert(friends.error);
      UI.showCreateGroupModal(friends);
    });
    el('confirm-create-group').addEventListener('click', () => this.createGroup());
    el('clear-cache-btn').addEventListener('click', () => this.clearLocalCache());
    el('friend-requests-badge').addEventListener('click', async () => {
      const requests = await API.getPendingRequests(currentUser.id);
      if (requests.error) return alert(requests.error);
      UI.showFriendRequests(requests);
    });

    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.switchTab(btn.dataset.tab));
    });
    document.querySelectorAll('.modal-close').forEach((btn) => {
      btn.addEventListener('click', () => UI.hide(btn.dataset.close));
    });
    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) overlay.classList.add('hidden');
      });
    });
  },

  // ---------- WS 事件 ----------
  setupWebSocketHandlers() {
    WS.on('authenticated', () => {});

    WS.on('new_private_msg', (data) => {
      if (!currentUser) return;
      const msg = data.message;
      const convId = Number(msg.sender_id) === Number(currentUser.id) ? Number(msg.receiver_id) : Number(msg.sender_id);
      CACHE.addMessage(currentUser.id, 'friend', convId, msg);
      if (UI.currentChatType === 'friend' && Number(UI.currentChat) === convId) UI.appendMessage(msg);
    });

    WS.on('new_group_msg', (data) => {
      if (!currentUser) return;
      const msg = data.message;
      CACHE.addMessage(currentUser.id, 'group', msg.group_id, msg);
      if (UI.currentChatType === 'group' && Number(UI.currentChat) === Number(msg.group_id)) UI.appendMessage(msg);
    });

    WS.on('new_file_msg', (data) => {
      if (!currentUser) return;
      const msg = data.message;
      const type = msg.type === 'group' ? 'group' : 'friend';
      const convId = type === 'group' ? msg.group_id : (
        Number(msg.sender_id) === Number(currentUser.id) ? Number(msg.receiver_id) : Number(msg.sender_id)
      );
      CACHE.addMessage(currentUser.id, type, convId, msg);
      if (UI.currentChatType === type && Number(UI.currentChat) === Number(convId)) UI.appendMessage(msg);
    });

    WS.on('msg_recalled', (data) => {
      if (!currentUser) return;
      const msg = data.message;
      const type = msg.type === 'group' ? 'group' : 'friend';
      const convId = type === 'group' ? msg.group_id : (
        Number(msg.sender_id) === Number(currentUser.id) ? Number(msg.receiver_id) : Number(msg.sender_id)
      );
      CACHE.updateMessage(currentUser.id, type, convId, msg.id, { status: 'recalled' });
      if (UI.currentChatType === type && Number(UI.currentChat) === Number(convId)) UI.updateMessageRecall(msg.id);
    });

    WS.on('friend_online', (data) => UI.updateOnlineStatus(data.userId, true));
    WS.on('friend_offline', (data) => UI.updateOnlineStatus(data.userId, false));
    WS.on('online_users', (data) => {
      if (!currentUser) return;
      UI.onlineUsers = new Set((data.userIds || []).map(Number));
      if (UI.currentTab === 'friends') this.refreshFriendList();
      if (UI.currentChatType === 'friend' && UI.currentChat) {
        UI.renderFriendChatHeader(
          UI.currentChat,
          UI.onlineUsers.has(Number(UI.currentChat)),
          UI.blockedUsers.has(Number(UI.currentChat))
        );
      }
    });

    WS.on('friend_request', () => this.refreshFriendRequestsBadge());
    WS.on('request_handled', () => this.refreshFriendRequestsBadge());
    WS.on('new_friend', () => {
      if (UI.currentTab === 'friends') this.refreshFriendList();
    });

    WS.on('friend_removed', (data) => {
      if (!currentUser) return;
      const by = (data && data.by) || {};
      this.showToast(`⚠ ${by.username || '#' + by.id || '对方'} 已解除好友关系`);
      if (UI.currentChatType === 'friend' && Number(UI.currentChat) === Number(by.id)) this.resetChatView();
      if (UI.currentTab === 'friends') this.refreshFriendList();
    });

    WS.on('group_added', (data) => {
      if (!currentUser) return;
      const group = (data && data.group) || {};
      this.showToast(`你已被加入群聊：${group.name || '#' + group.id}`);
      if (UI.currentTab === 'groups') this.refreshGroupList();
    });

    WS.on('group_updated', (data) => {
      if (!currentUser) return;
      const group = (data && data.group) || {};
      if (UI.currentTab === 'groups') this.refreshGroupList();
      if (UI.currentChatType === 'group' && Number(UI.currentChat) === Number(group.id)) {
        UI.loadChatView('group', group.id);
      }
      this.showToast(`群聊「${group.name || '#' + group.id}」信息已更新`);
    });

    WS.on('group_removed', (data) => {
      if (!currentUser) return;
      const groupId = data && data.groupId;
      this.showToast(`你已被移出群聊 #${groupId}`);
      if (UI.currentChatType === 'group' && Number(UI.currentChat) === Number(groupId)) this.resetChatView();
      if (UI.currentTab === 'groups') this.refreshGroupList();
    });

    WS.on('group_deleted', (data) => {
      if (!currentUser) return;
      const groupId = data && data.groupId;
      this.showToast(`群聊「${(data && data.groupName) || '#' + groupId}」已解散`);
      if (UI.currentChatType === 'group' && Number(UI.currentChat) === Number(groupId)) this.resetChatView();
      if (UI.currentTab === 'groups') this.refreshGroupList();
    });

    WS.on('mention', (data) => {
      if (UI.currentChatType !== 'group' || Number(UI.currentChat) !== Number(data.groupId)) return;
      const members = UI.el('chat-members');
      const notice = document.createElement('div');
      notice.className = 'mention-notice';
      notice.textContent = `${(data.from && data.from.username) || ''} @了你`;
      notice.onclick = () => {
        UI.el('message-input').focus();
        notice.remove();
      };
      members.parentNode.insertBefore(notice, members.nextSibling);
      setTimeout(() => notice.remove(), 6000);
    });

    WS.on('openclaw_request', (data) => {
      const ip = (data && data.fromIp) || '';
      this.showToast(`📡 ${ip} 请求互联 OpenClaw，请到「好友请求」中处理`);
    });

    WS.on('openclaw_request_handled', () => {
      if (document.getElementById('ai-peer-list')) this.renderAiPeers();
    });

    WS.on('error', (data) => {
      const message = (data && data.message) || '操作失败，请重试';
      this.showToast(`⚠ ${message}`);
    });

    WS.on('send_error', () => this.showToast('消息发送失败，请检查连接'));

    WS.on('ws_connected', () => {
      const el = document.getElementById('connection-status');
      if (el) {
        el.textContent = '已连接';
        el.style.color = '#4ade80';
        el.style.background = 'transparent';
      }
      if (UI.currentChatType && UI.currentChat) UI.loadChatView(UI.currentChatType, UI.currentChat);
    });

    WS.on('ws_disconnected', () => {
      if (!currentUser) return;
      let el = document.getElementById('connection-status');
      if (!el) {
        el = document.createElement('div');
        el.id = 'connection-status';
        el.style.cssText = 'position:fixed;top:0;right:0;padding:4px 12px;font-size:12px;z-index:999;background:#e94560;color:#fff;border-radius:0 0 0 4px';
        document.body.appendChild(el);
      }
      el.textContent = '连接断开，正在重连...';
      el.style.color = '#fff';
      el.style.background = '#e94560';
    });

    WS.on('kicked', () => {
      if (currentUser) CACHE.clearUserCaches(currentUser.id);
      CACHE.clearUser();
      currentUser = null;
      UI.currentChat = null;
      UI.currentChatType = null;
      UI.onlineUsers = new Set();
      UI.blockedUsers = new Set();
      UI.hide('app');
      UI.show('login-page');
      this.showToast('⚠ 该账号已在其他设备登录，本页面已断开，4 秒后返回登录页');
      setTimeout(() => location.reload(), 4000);
    });
  },
};

document.addEventListener('DOMContentLoaded', () => APP.init());
