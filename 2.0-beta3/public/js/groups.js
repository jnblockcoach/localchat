// 群聊操作（挂载到 APP）
window.APP_GROUPS = {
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

};
