// 消息、文件、撤回与 @ 提及（挂载到 APP）
const MENTION_TTL = 30000;

window.APP_CHAT = {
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
    this._mentionState = { query, filtered, index: 0 };
  },

  hideMention() {
    this._mentionState = null;
    UI.el('mention-dropdown').classList.add('hidden');
  },

  moveMention(dir) {
    if (!this._mentionState) return;
    const items = UI.el('mention-dropdown').querySelectorAll('.mention-item');
    if (items.length === 0) return;
    items[this._mentionState.index].classList.remove('active');
    this._mentionState.index = (this._mentionState.index + dir + items.length) % items.length;
    items[this._mentionState.index].classList.add('active');
    items[this._mentionState.index].scrollIntoView({ block: 'nearest' });
  },

  selectMention() {
    if (!this._mentionState) return;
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

};
