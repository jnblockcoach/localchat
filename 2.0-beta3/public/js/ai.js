// AI 助理与机器互联（挂载到 APP）
window.APP_AI = {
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

};
