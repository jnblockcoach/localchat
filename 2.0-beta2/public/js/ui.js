// UI 渲染层：只负责 DOM 渲染与展示状态，不发起业务请求（loadChatView 除外）
window.UI = {
  currentChat: null,
  currentChatType: null,
  currentTab: 'friends',
  onlineUsers: new Set(),
  blockedUsers: new Set(),
  _chatLoadToken: 0,
  _cachedText: {},
  _loadingText: new Set(),

  el(id) {
    return document.getElementById(id);
  },
  getEl(id) {
    return document.getElementById(id);
  },
  show(id) {
    this.el(id).classList.remove('hidden');
  },
  hide(id) {
    this.el(id).classList.add('hidden');
  },

  // 属性安全转义（同时用于文本与属性）
  escapeHtml(text) {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return String(text ?? '').replace(/[&<>"']/g, (c) => map[c]);
  },

  formatTime(value) {
    try {
      const date = new Date(value + 'Z');
      if (Number.isNaN(date.getTime())) return value || '';
      const now = new Date();
      const hm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
      if (date.toDateString() === now.toDateString()) return hm;
      return `${date.getMonth() + 1}/${date.getDate()} ${hm}`;
    } catch {
      return value || '';
    }
  },

  canRecall(createdAt) {
    return Date.now() - new Date(createdAt + 'Z').getTime() <= 120000;
  },

  // ---------- 侧栏 ----------
  renderSidebarList(items, type) {
    const list = this.el('sidebar-list');
    if (!Array.isArray(items) || items.length === 0) {
      list.innerHTML = `<div class="no-results">暂无${type === 'friend' ? '好友' : '群聊'}</div>`;
      return;
    }

    const colors = ['#e94560', '#0f3460', '#4ade80', '#f59e0b', '#8b5cf6', '#06b6d4', '#f472b6', '#34d399'];
    list.innerHTML = items
      .map((item) => {
        const id = item.id;
        const name = type === 'friend' ? item.username : item.name;
        const sub = type === 'friend' ? item.ip : `${item.member_count} 人`;
        const avatar = this.escapeHtml(String(name).charAt(0).toUpperCase());
        const active = this.currentChatType === type && Number(this.currentChat) === Number(id);
        const online = type === 'friend' && this.onlineUsers.has(Number(id));
        const roleBadge = type === 'group' && item.my_role === 'admin' ? '<span class="admin-badge">管理员</span>' : '';
        const muteBadge = type === 'group' && item.is_muted ? '<span class="mute-badge">免打扰</span>' : '';
        return `
          <div class="sidebar-item ${active ? 'active' : ''}" data-type="${type}" data-id="${id}"
               onclick="UI.selectChat('${type}', ${id})">
            <div class="sidebar-item-avatar" style="background:${colors[Number(id) % colors.length]}">${avatar}</div>
            <div class="sidebar-item-info">
              <div class="sidebar-item-name">${this.escapeHtml(name)} ${roleBadge} ${muteBadge}</div>
              <div class="sidebar-item-sub">${this.escapeHtml(sub)}</div>
            </div>
            <div class="sidebar-item-status ${online ? 'online' : 'offline'}"></div>
          </div>`;
      })
      .join('');
  },

  selectChat(type, id) {
    this.currentChatType = type;
    this.currentChat = id;
    document.querySelectorAll('.sidebar-item').forEach((el) => el.classList.remove('active'));
    const active = document.querySelector(`.sidebar-item[data-type="${type}"][data-id="${id}"]`);
    if (active) active.classList.add('active');
    APP.clearMentionCache();
    APP.hideMention();
    this.loadChatView(type, id);
  },

  async loadChatView(type, id) {
    const token = ++this._chatLoadToken;
    const stillCurrent = () =>
      this._chatLoadToken === token && this.currentChatType === type && Number(this.currentChat) === Number(id);

    const container = this.el('messages');
    container.innerHTML = '<div class="no-chat-selected"><p>加载中...</p></div>';
    this.el('chat-input-area').classList.remove('hidden');
    this.el('typing-indicator').textContent = '';

    if (type === 'friend') {
      const item = document.querySelector(`.sidebar-item[data-type="friend"][data-id="${id}"]`);
      const name = item ? item.querySelector('.sidebar-item-name').textContent : '好友';
      this.el('chat-title').textContent = name;
      this.renderFriendChatHeader(id, this.onlineUsers.has(Number(id)), this.blockedUsers.has(Number(id)));
    } else {
      try {
        const data = await API.getGroupInfo(id, currentUser.id);
        if (!stillCurrent()) return;
        if (!data || data.error) throw new Error(data && data.error);
        this.el('chat-title').textContent = data.group.name;

        const MAX_SHOW = 10;
        const shown = data.members.slice(0, MAX_SHOW);
        let names = shown.map((m) => this.escapeHtml(m.username)).join(', ');
        if (data.members.length > MAX_SHOW) names += ` 等${data.members.length}人`;
        const isCreator = Number(data.group.creator_id) === Number(currentUser.id);
        const myRole = (data.members.find((m) => Number(m.id) === Number(currentUser.id)) || {}).role;

        const muteStatus = await API.getMuteStatus(currentUser.id, id);
        if (!stillCurrent()) return;
        const isMuted = !!(muteStatus && muteStatus.muted);
        const muteBtn = `<button class="mute-btn ${isMuted ? 'muted' : ''}" data-group-id="${id}"
          onclick="APP.toggleMute(${id})">${isMuted ? '取消免打扰' : '免打扰'}</button>`;

        let buttons = '';
        if (isCreator || myRole === 'admin') {
          buttons += `
            <button class="member-btn" onclick="APP.showAddGroupMember(${id})">添加</button>
            <button class="member-btn remove" onclick="APP.showRemoveGroupMember(${id})">移除</button>
            <button class="member-btn" onclick="APP.showAnnouncement(${id})">公告</button>${muteBtn}`;
        } else {
          buttons += `<button class="member-btn" onclick="APP.showAnnouncement(${id})">公告</button>${muteBtn}`;
        }
        if (isCreator) {
          buttons += `
            <button class="member-btn" onclick="APP.showTransferAdmin(${id})">转让</button>
            <button class="member-btn remove" onclick="APP.deleteGroup(${id})">删除群聊</button>`;
        } else {
          buttons += `<button class="member-btn remove" onclick="APP.leaveGroup(${id})">退出群聊</button>`;
        }
        this.el('chat-members').innerHTML = `成员 (${data.members.length}人): ${names} ${buttons}`;
      } catch {
        if (!stillCurrent()) return;
        this.el('chat-title').textContent = '群聊';
        this.el('chat-members').textContent = '';
      }
    }

    const cached = CACHE.getMessages(currentUser.id, type, id);
    if (cached.length > 0 && stillCurrent()) this.renderMessages(cached);

    try {
      const messages =
        type === 'friend'
          ? await API.getPrivateHistory(currentUser.id, id, 100, currentUser.id)
          : await API.getGroupHistory(id, 100, currentUser.id);
      if (!stillCurrent()) return;
      if (!Array.isArray(messages)) throw new Error('bad history');
      CACHE.setMessages(currentUser.id, type, id, messages);
      this.renderMessages(messages);
    } catch {
      if (!stillCurrent()) return;
      if (cached.length === 0) container.innerHTML = '<div class="no-chat-selected"><p>暂无消息</p></div>';
    }

    if (stillCurrent()) setTimeout(() => (container.scrollTop = container.scrollHeight), 50);
  },

  // ---------- 消息渲染 ----------
  renderMessages(messages) {
    const container = this.el('messages');
    if (!Array.isArray(messages) || messages.length === 0) {
      container.innerHTML = '<div class="no-chat-selected"><p>暂无消息</p></div>';
      return;
    }
    container.innerHTML = messages.map((m) => this.renderMessage(m)).join('');
    setTimeout(() => (container.scrollTop = container.scrollHeight), 10);
  },

  renderMessage(msg) {
    const isOutgoing = Number(msg.sender_id) === Number(currentUser.id);
    const side = isOutgoing ? 'outgoing' : 'incoming';
    const time = msg.created_at ? this.formatTime(msg.created_at) : '';
    const recalled = msg.status === 'recalled';

    if (recalled) {
      return `
        <div class="message ${side} recalled" data-id="${msg.id}">
          <div class="message-sender">${isOutgoing ? '' : this.escapeHtml(msg.sender_name || '')}</div>
          <div class="message-bubble recalled-text">[消息已撤回]</div>
          <div class="message-time">${time}</div>
        </div>`;
    }

    const recallBtn =
      isOutgoing && this.canRecall(msg.created_at)
        ? `<span class="message-status" style="cursor:pointer;color:#e94560" onclick="APP.recallMessage(${msg.id})">撤回</span>`
        : '';

    if (msg.file_id) {
      return `
        <div class="message ${side}" data-id="${msg.id}">
          <div class="message-sender">${isOutgoing ? '' : this.escapeHtml(msg.sender_name || '')}</div>
          ${this.renderFileMessage(msg)}
          <div style="display:flex;gap:8px;align-items:center">
            <span class="message-time">${time}</span>${recallBtn}
          </div>
        </div>`;
    }

    const content = this.escapeHtml(msg.content)
      .replace(/\n/g, '<br>')
      .replace(/@([^\s@]+)/g, '<span class="mention-highlight">@$1</span>');

    return `
      <div class="message ${side}" data-id="${msg.id}">
        <div class="message-sender">${isOutgoing ? '' : this.escapeHtml(msg.sender_name || '')}</div>
        <div class="message-bubble">${content}</div>
        <div style="display:flex;gap:8px;align-items:center">
          <span class="message-time">${time}</span>${recallBtn}
        </div>
      </div>`;
  },

  renderFileMessage(msg) {
    const file = msg.file;
    if (!file) return '';
    const ext = String(file.original_name).split('.').pop().toLowerCase();
    const size =
      file.size > 1024 * 1024
        ? `${(file.size / 1024 / 1024).toFixed(1)} MB`
        : `${(file.size / 1024).toFixed(1)} KB`;
    const previewUrl = `/api/files/${file.id}/preview?userId=${currentUser.id}`;
    const downloadUrl = `/api/files/${file.id}/download?userId=${currentUser.id}`;
    const name = this.escapeHtml(file.original_name);

    let body = '';
    if (['jpg', 'jpeg', 'png', 'bmp'].includes(ext)) {
      body = `<img src="${previewUrl}" class="file-preview-image" onclick="window.open('${downloadUrl}')" />`;
    } else if (ext === 'mp4') {
      body = `<video src="${previewUrl}" class="file-preview-video" controls preload="metadata"></video>`;
    } else if (['mp3', 'wav'].includes(ext)) {
      body = `<audio src="${previewUrl}" class="file-preview-audio" controls preload="metadata"></audio>`;
    } else if (['md', 'txt'].includes(ext)) {
      if (file.size > 200 * 1024) {
        body = `<div class="file-preview-text-loading" style="color:#888">文件较大 (${size})，请点击 ⬇ 下载查看</div>`;
      } else if (this._cachedText[file.id]) {
        body = `<div class="file-preview-text">${this.renderMarkdown(this._cachedText[file.id])}</div>`;
      } else {
        body = `<div class="file-preview-text-loading" data-file-id="${file.id}">加载中...</div>`;
        this._loadTextPreview(file.id, previewUrl);
      }
    }

    return `
      <div class="message-bubble file-message">
        <div class="file-header">
          <span class="file-icon">${this._fileIcon(ext)}</span>
          <div class="file-info">
            <div class="file-name">${name}</div>
            <div class="file-size">${size}</div>
          </div>
          <a href="${downloadUrl}" class="file-download-btn" download="${name}" title="下载">⬇</a>
        </div>
        ${body ? `<div class="file-body">${body}</div>` : ''}
      </div>`;
  },

  _fileIcon(ext) {
    const icons = {
      md: '📝', txt: '📄', jpg: '🖼', jpeg: '🖼', png: '🖼', bmp: '🖼',
      mp3: '🎵', wav: '🎵', mp4: '🎬',
    };
    return icons[ext] || '📎';
  },

  async _loadTextPreview(fileId, url) {
    if (this._loadingText.has(fileId)) return;
    this._loadingText.add(fileId);
    const pick = () => document.querySelector(`.file-preview-text-loading[data-file-id="${fileId}"]`);
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const keys = Object.keys(this._cachedText);
      while (keys.length >= 50) delete this._cachedText[keys.shift()];
      this._cachedText[fileId] = text;
      const el = pick();
      if (el) el.outerHTML = `<div class="file-preview-text">${this.renderMarkdown(text)}</div>`;
    } catch {
      const el = pick();
      if (el) el.textContent = '加载失败';
    } finally {
      this._loadingText.delete(fileId);
    }
  },

  renderMarkdown(text) {
    let html = this.escapeHtml(text);
    html = html.replace(/^### (.+)$/gm, '<h4>$1</h4>');
    html = html.replace(/^## (.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^# (.+)$/gm, '<h2>$1</h2>');
    html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    html = html.replace(/\*(.+?)\*/g, '<em>$1</em>');
    html = html.replace(/`(.+?)`/g, '<code>$1</code>');
    html = html.replace(/```([\s\S]*?)```/g, '<pre><code>$1</code></pre>');
    html = html.replace(/^- (.+)$/gm, '<li>$1</li>');
    html = html.replace(/(<li>.*<\/li>\n?)+/g, '<ul>$&</ul>');
    html = html.replace(/\[(.+?)\]\((.+?)\)/g, (m, label, url) => {
      const raw = url
        .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      let href = null;
      try {
        const parsed = new URL(raw);
        if (['http:', 'https:', 'mailto:', 'ftp:'].includes(parsed.protocol)) href = parsed.href;
      } catch {}
      return href
        ? `<a href="${this.escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`
        : `${label}(${url})`;
    });
    html = html.replace(/\$\$(.+?)\$\$/g, '<div class="latex-block">$$$1$$</div>');
    html = html.replace(/\$(.+?)\$/g, '<span class="latex-inline">$$$1$$</span>');
    return html.replace(/\n/g, '<br>');
  },

  appendMessage(msg) {
    const container = this.el('messages');
    const empty = container.querySelector('.no-chat-selected');
    if (empty) container.innerHTML = '';
    container.insertAdjacentHTML('beforeend', this.renderMessage(msg));
    container.scrollTop = container.scrollHeight;
  },

  updateMessageRecall(messageId) {
    const el = document.querySelector(`.message[data-id="${messageId}"]`);
    if (!el) return;
    const bubble = el.querySelector('.message-bubble');
    if (bubble) {
      bubble.textContent = '[消息已撤回]';
      bubble.className = 'message-bubble recalled-text';
    }
    const status = el.querySelector('.message-status');
    if (status) status.remove();
    el.classList.add('recalled');
  },

  // ---------- 头部/状态 ----------
  renderFriendChatHeader(friendId, isOnline, isBlocked) {
    this.el('chat-members').innerHTML = `${isOnline ? '🟢 在线' : '🔴 离线'}
      <button class="block-btn ${isBlocked ? 'blocked' : ''}" onclick="APP.toggleBlock(${friendId})">${isBlocked ? '已拉黑' : '拉黑'}</button>
      <button class="block-btn unfriend-btn" onclick="APP.deleteFriend(${friendId})">删除好友</button>`;
  },

  updateOnlineStatus(userId, isOnline) {
    if (isOnline) this.onlineUsers.add(Number(userId));
    else this.onlineUsers.delete(Number(userId));
    const el = document.querySelector(`.sidebar-item[data-type="friend"][data-id="${userId}"]`);
    if (!el) return;
    const dot = el.querySelector('.sidebar-item-status');
    if (dot) dot.className = `sidebar-item-status ${isOnline ? 'online' : 'offline'}`;
    if (this.currentChatType === 'friend' && Number(this.currentChat) === Number(userId)) {
      this.renderFriendChatHeader(userId, isOnline, this.blockedUsers.has(Number(userId)));
    }
  },

  updateBlockButton(friendId, isBlocked) {
    if (this.currentChatType === 'friend' && Number(this.currentChat) === Number(friendId)) {
      this.renderFriendChatHeader(friendId, this.onlineUsers.has(Number(friendId)), isBlocked);
    }
  },

  showFriendRequestBadge(count) {
    const badge = this.el('friend-requests-badge');
    if (count > 0) {
      badge.classList.remove('hidden');
      badge.innerHTML = `📩 ${count} 个好友请求待处理 <span style="font-size:11px">(点击查看)</span>`;
    } else {
      badge.classList.add('hidden');
    }
  },

  // ---------- 弹窗 ----------
  showSearchResults(results) {
    const body = this.el('search-results-body');
    if (!Array.isArray(results) || results.length === 0) {
      body.innerHTML = '<div class="no-results">未找到匹配的用户</div>';
    } else {
      body.innerHTML = results
        .map(
          (u) => `
          <div class="search-result-item">
            <div class="search-result-info">
              <div class="search-result-name">${this.escapeHtml(u.username)}</div>
              <div class="search-result-ip">IP: ${this.escapeHtml(u.ip)}</div>
            </div>
            <button class="search-result-action" onclick="APP.addFriend(${u.id})"
              ${Number(u.id) === Number(currentUser.id) ? 'disabled' : ''}>
              ${Number(u.id) === Number(currentUser.id) ? '自己' : '添加好友'}
            </button>
          </div>`
        )
        .join('');
    }
    this.show('search-results-modal');
  },

  showFriendRequests(requests) {
    const body = this.el('friend-requests-body');
    this.loadAiPeerRequests(body);
    if (!Array.isArray(requests) || requests.length === 0) {
      body.innerHTML = '<div class="no-results">暂无好友请求</div>';
    } else {
      body.innerHTML = requests
        .map(
          (r) => `
          <div class="friend-request-item" data-request-id="${r.request_id}">
            <div class="friend-request-info">
              <div class="search-result-name">${this.escapeHtml(r.username)}</div>
              <div class="search-result-ip">IP: ${this.escapeHtml(r.ip)}</div>
            </div>
            <button class="friend-request-action accept" onclick="APP.acceptFriend(${r.id})">接受</button>
          </div>`
        )
        .join('');
    }
    this.show('friend-requests-modal');
  },

  async loadAiPeerRequests(body) {
    let peers = [];
    try {
      const res = await API.getAiPeers(currentUser ? currentUser.id : null);
      peers = (res && res.peers) || [];
    } catch {}
    if (!Array.isArray(peers)) return;
    const pending = peers.filter((p) => p.status === 'pending');
    const accepted = peers.filter((p) => p.status === 'accepted');
    if (pending.length === 0 && accepted.length === 0) return;

    const wrap = document.createElement('div');
    wrap.style.cssText = 'border-top:1px solid rgba(255,255,255,0.1);margin-top:12px;padding-top:12px';
    const rows = [];
    if (pending.length > 0) {
      rows.push('<div style="font-weight:bold;margin-bottom:8px">📡 OpenClaw 互联请求</div>');
      rows.push(
        pending
          .map(
            (p) => `
          <div class="friend-request-item">
            <div class="friend-request-info">
              <div class="search-result-name">机器 ${this.escapeHtml(p.ip)} 请求互联 OpenClaw</div>
              <div class="search-result-ip">同意后本服务器将使用该机器的 OpenClaw</div>
            </div>
            <button class="friend-request-action accept" data-peer-accept="${this.escapeHtml(p.ip)}">同意</button>
            <button class="friend-request-action" data-peer-reject="${this.escapeHtml(p.ip)}" style="background:#555">拒绝</button>
          </div>`
          )
          .join('')
      );
    }
    if (accepted.length > 0) {
      rows.push('<div style="font-weight:bold;margin:10px 0 8px">✅ 已互联 OpenClaw</div>');
      rows.push(
        accepted
          .map(
            (p) => `
          <div class="friend-request-item">
            <div class="friend-request-info">
              <div class="search-result-name">机器 ${this.escapeHtml(p.ip)}</div>
              <div class="search-result-ip">本服务器可使用该机器的 OpenClaw</div>
            </div>
            <button class="friend-request-action" data-peer-disconnect="${this.escapeHtml(p.ip)}" style="background:#555">断开</button>
          </div>`
          )
          .join('')
      );
    }
    wrap.innerHTML = rows.join('');
    body.appendChild(wrap);
    wrap.querySelectorAll('[data-peer-accept]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await API.acceptAiPeer(btn.dataset.peerAccept, currentUser.id);
        alert(res.error ? res.error : res.message || '已同意互联');
        this.hide('friend-requests-modal');
      });
    });
    wrap.querySelectorAll('[data-peer-reject]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await API.rejectAiPeer(btn.dataset.peerReject, currentUser.id);
        alert(res.error ? res.error : res.message || '已拒绝互联');
        this.hide('friend-requests-modal');
      });
    });
    wrap.querySelectorAll('[data-peer-disconnect]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await API.disconnectAiPeer(btn.dataset.peerDisconnect, currentUser.id);
        alert(res.error ? res.error : res.message || '已断开互联');
        this.hide('friend-requests-modal');
      });
    });
  },

  showCreateGroupModal(friends) {
    const list = this.el('group-member-list');
    if (!Array.isArray(friends) || friends.length === 0) {
      list.innerHTML = '<div class="no-results">暂无好友可选，请先添加好友</div>';
      this.show('create-group-modal');
      return;
    }
    list.innerHTML = friends
      .map(
        (f) => `
        <div class="member-checkbox-item">
          <input type="checkbox" id="gm-${f.id}" value="${f.id}">
          <label for="gm-${f.id}">${this.escapeHtml(f.username)} (${this.escapeHtml(f.ip)})</label>
        </div>`
      )
      .join('');
    this.show('create-group-modal');
  },
};
