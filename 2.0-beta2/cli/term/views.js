const termkit = require('terminal-kit');
const term = termkit.terminal;

module.exports = {
async _showRequestsView() {
    try {
      const res = await this.client.getPendingRequests(this.currentUser.id);
      this._reqList = Array.isArray(res) ? res : [];
    } catch { this._reqList = []; }
    // 加载 OpenClaw 互联请求（与好友请求同等级展示）
    try {
      const pres = await this.client.getAiPeers(this.currentUser ? this.currentUser.id : null);
      this._aiPeers = (pres && Array.isArray(pres.peers)) ? pres.peers : [];
      this._aiPeersPending = this._aiPeers.filter((p) => p.status === 'pending');
      if (pres && pres.error) this._aiPeersError = pres.error;
    } catch {
      this._aiPeers = [];
      this._aiPeersPending = [];
    }
    this._reqIndex = 0;
    this._uiMode = 'requests';
    term.hideCursor(true);
    this._renderRequestsView();
  },

_renderRequestsView(errMsg) {
    this._drawFull();
    const W = this._screenW();
    const H = this._screenH();
    const cx = Math.max(0, Math.floor((W - 56) / 2));
    const cy = Math.max(0, Math.floor((H - 14) / 2));
    this._box(cx, cy, 56, 14);
    this._put(cx + 2, cy + 1, ' 好友请求 (' + this._reqList.length + ')   [Y]接受 [N]拒绝 [ESC]返回', 'brightCyan');
    this._put(cx + 2, cy + 2, '\u2500'.repeat(52), 'gray');

    const peers = this._aiPeersPending || [];
    let friendTop = cy + 3;
    if (this._reqList.length === 0 && peers.length === 0) {
      this._put(cx + 2, cy + 4, ' 暂无好友请求/互联请求，按 ESC 返回', 'gray');
    } else {
      if (peers.length > 0) {
        let py = cy + 3;
        this._put(cx + 2, py, ' ── OpenClaw 互联请求 ──', 'brightCyan');
        py++;
        for (const p of peers.slice(0, 3)) {
          this._put(cx + 2, py, ' 📡 机器 ' + p.ip + ' 请求互联 OpenClaw', 'white');
          py++;
        }
        if (peers.length > 3) {
          this._put(cx + 2, py, ' … 另有 ' + (peers.length - 3) + ' 条请求', 'gray');
          py++;
        }
        this._put(cx + 2, py, '   Y 同意 / N 拒绝互联', 'gray');
        py++;
        friendTop = py;
      }
      const maxRows = Math.max(0, cy + 12 - friendTop);
      for (let i = 0; i < Math.min(this._reqList.length, maxRows, 9); i++) {
        const r = this._reqList[i];
        const y = friendTop + i;
        const style = i === this._reqIndex ? 'brightWhite.bgBlue' : 'white';
        this._put(cx + 2, y, '  #' + r.id + ' ' + r.username + ' (' + (r.ip || '') + ')', style);
      }
    }
    this._put(cx + 2, cy + 13, errMsg ? '⚠ ' + errMsg : ' 上下键选择  Y接受  N拒绝  ESC返回', errMsg ? 'red' : 'gray');
  },

async _handleRequestsKey(name) {
    if (name === 'UP') {
      if (this._reqIndex > 0) { this._reqIndex--; this._renderRequestsView(); }
      return;
    }

    if (name === 'DOWN') {
      if (this._reqIndex < this._reqList.length - 1) { this._reqIndex++; this._renderRequestsView(); }
      return;
    }

    if (name === 'Y' || name === 'y') {
      // L3：互联请求优先处理（视图顶部展示）
      if (this._aiPeersPending && this._aiPeersPending.length > 0) {
        const peer = this._aiPeersPending[0];
        const result = await this.client.acceptAiPeer(peer.ip, this.currentUser.id);
        if (result.error) { this._renderRequestsView(result.error); return; }
        await this._showRequestsView();
        this._appendSystemMsg('✓ 已同意与 ' + peer.ip + ' 的 OpenClaw 互联（对话上下文将重新开始）');
        return;
      }
      const r = this._reqList[this._reqIndex];
      if (!r) return;
      await this._doAcceptFriend(r.id);
      await this._refreshReqList();
      return;
    }

    if (name === 'N' || name === 'n') {
      // 互联请求与好友请求同一视图；AI 请求优先处理。
      if (this._aiPeersPending && this._aiPeersPending.length > 0) {
        const peer = this._aiPeersPending[0];
        const result = await this.client.rejectAiPeer(peer.ip, this.currentUser.id);
        if (result.error) { this._renderRequestsView(result.error); return; }
        await this._showRequestsView();
        this._appendSystemMsg('已拒绝与 ' + peer.ip + ' 的 OpenClaw 互联');
        return;
      }
      const r = this._reqList[this._reqIndex];
      if (!r) return;
      const result = await this.client.rejectFriend(this.currentUser.id, r.id);
      if (result.error) {
        this._renderRequestsView('拒绝失败: ' + result.error);
      } else {
        await this._refreshReqList();
      }
      return;
    }
  },

async _showAiView() {
    try {
      const res = await this.client.getAiStatus(this.currentUser ? this.currentUser.id : null);
      if (res && res.error) {
        this._aiStatus = { openclaw: { running: false }, account: null, error: res.error };
      } else {
        this._aiStatus = res;
      }
    } catch {
      this._aiStatus = { openclaw: { running: false }, account: null };
    }
    // 加载互联 OpenClaw 列表（含已互联的对方机器）
    try {
      const pres = await this.client.getAiPeers(this.currentUser ? this.currentUser.id : null);
      this._aiPeers = (pres && Array.isArray(pres.peers)) ? pres.peers : [];
      this._aiPeersPending = this._aiPeers.filter((p) => p.status === 'pending');
      if (pres && pres.error) this._aiPeersError = pres.error;
    } catch {
      this._aiPeers = [];
      this._aiPeersPending = [];
    }
    this._uiMode = 'ai';
    term.hideCursor(true);
    this._renderAiView();
  },

_renderAiView(errMsg) {
    this._drawFull();
    const W = this._screenW();
    const H = this._screenH();
    const cx = Math.max(0, Math.floor((W - 56) / 2));
    const cy = Math.max(0, Math.floor((H - 14) / 2));
    this._box(cx, cy, 56, 14);
    this._put(cx + 2, cy + 1, ' AI 助理   [Enter]注册  [V]Workspace  [I]互联  [ESC]返回', 'brightCyan');
    this._put(cx + 2, cy + 2, '\u2500'.repeat(52), 'gray');

    const st = this._aiStatus || {};
    if (st.error) {
      this._put(cx + 2, cy + 4, ' ' + st.error, 'red');
      this._put(cx + 2, cy + 13, ' 按 ESC 返回', 'gray');
      return;
    }
    const oc = st.openclaw || {};
    const acc = st.account || null;

    this._put(cx + 2, cy + 4, ' 本机 OpenClaw: ' + (oc.running ? '● 运行中' : '○ 未检测到'), oc.running ? 'green' : 'red');
    if (acc) {
      const idLabel = acc.display_id || ('openclaw-' + acc.ip + '-?');
      this._put(cx + 2, cy + 5, ' 已注册 AI 助理: ' + acc.username + ' [' + idLabel + ']', 'yellow');
    } else {
      this._put(cx + 2, cy + 5, ' 未注册 AI 助理', 'gray');
    }
    if (oc.running && !acc) {
      this._put(cx + 2, cy + 7, ' 按 Enter 注册（输入名称，注册后自动加为好友）', 'gray');
    }
    if (acc) {
      this._put(cx + 2, cy + 7, ' V 查看Workspace   I 互联其他机器 OpenClaw', 'gray');
    }
    // 显示互联 OpenClaw 列表（含已互联的对方机器）
    const peers = this._aiPeers || [];
    let py = 8;
    for (let i = 0; i < Math.min(peers.length, 3); i++) {
      const p = peers[i];
      const st = p.status === 'accepted' ? '● 已互联' : '○ 等待对方确认';
      this._put(cx + 2, cy + py, ' 📡 ' + p.ip + '  ' + st + (p.status === 'accepted' ? '  [X]断开' : ''), p.status === 'accepted' ? 'green' : 'yellow');
      py++;
    }
    if (peers.length > 3) this._put(cx + 2, cy + py, ' … 共 ' + peers.length + ' 台', 'gray');
    this._put(cx + 2, cy + 13, errMsg ? '⚠ ' + errMsg : ' 按 Enter 注册  V Workspace  I 互联  ESC 返回', errMsg ? 'red' : 'gray');
  },

_renderWsView(errMsg) {
    this._drawFull();
    const W = this._screenW();
    const H = this._screenH();
    const cx = Math.max(0, Math.floor((W - 56) / 2));
    const cy = Math.max(0, Math.floor((H - 14) / 2));
    this._box(cx, cy, 56, 14);
    this._put(cx + 2, cy + 1, ' AI Workspace (本机)   ↑↓选择  Enter查看  B返回列表  ESC返回', 'brightCyan');
    this._put(cx + 2, cy + 2, '\u2500'.repeat(52), 'gray');

    if (this._wsView === 'content') {
      const file = this._wsFiles[this._wsIndex];
      const content = this._wsContent || '';
      this._put(cx + 2, cy + 3, ' ' + (file ? file.name : '') + ':', 'white');
      // 动态行数：利用可用屏幕高度
      const maxLines = Math.max(1, H - (cy + 6));
      const lines = content.split('\n');
      for (let i = 0; i < Math.min(lines.length, maxLines); i++) {
        this._put(cx + 2, cy + 4 + i, ' ' + lines[i].slice(0, 52), 'gray');
      }
      if (lines.length > maxLines) this._put(cx + 2, cy + 13, ` … 共 ${lines.length} 行，仅显示前 ${maxLines} 行`, 'gray');
    } else {
      if (this._wsFiles.length === 0) {
        this._put(cx + 2, cy + 4, ' Workspace 为空或不可读', 'gray');
      } else {
        for (let i = 0; i < Math.min(this._wsFiles.length, 9); i++) {
          const f = this._wsFiles[i];
          const y = cy + 3 + i;
          const style = i === this._wsIndex ? 'brightWhite.bgBlue' : 'white';
          this._put(cx + 2, y, ' ' + f.name + '  (' + (f.size / 1024).toFixed(1) + 'KB)', style);
        }
      }
    }
    this._put(cx + 2, cy + 13, errMsg ? '⚠ ' + errMsg : (this._wsView === 'content' ? ' B 返回列表  ESC 返回' : ' ↑↓选择  Enter 查看  ESC 返回'), errMsg ? 'red' : 'gray');
  },

async _loadWsFiles() {
    let errMsg;
    try {
      const res = await this.client.getAiWorkspace(null, this.currentUser ? this.currentUser.id : null);
      this._wsFiles = (res && Array.isArray(res.files)) ? res.files : [];
      this._wsIndex = 0;
      if (res && res.error) errMsg = res.error;
    } catch {
      this._wsFiles = [];
    }
    this._wsView = 'list';
    this._wsContent = '';
    this._renderWsView(errMsg);
  },

async _handleWsKey(name) {
    if (this._wsView === 'content') {
      if (name === 'B' || name === 'b') {
        this._wsView = 'list';
        this._renderWsView();
      }
      return;
    }
    if (name === 'UP') {
      if (this._wsIndex > 0) { this._wsIndex--; this._renderWsView(); }
      return;
    }
    if (name === 'DOWN') {
      if (this._wsIndex < this._wsFiles.length - 1) { this._wsIndex++; this._renderWsView(); }
      return;
    }
    if (name === 'ENTER') {
      const f = this._wsFiles[this._wsIndex];
      if (!f) return;
      try {
        const res = await this.client.getAiWorkspace(f.name, this.currentUser ? this.currentUser.id : null);
        if (res.error) { this._renderWsView(res.error); return; }
        this._wsContent = res.content || '';
        this._wsView = 'content';
        this._renderWsView();
      } catch {
        this._renderWsView('读取失败');
      }
      return;
    }
  },

async _handleAiKey(name) {
    if (this._wsView) {
      await this._handleWsKey(name);
      return;
    }
    if (name === 'V' || name === 'v') {
      const st = this._aiStatus || {};
      if (!st.account) {
        this._renderAiView('请先注册 AI 助理');
        return;
      }
      await this._loadWsFiles();
      return;
    }
    if (name === 'X' || name === 'x') {
      // 断开第一个已生效的互联
      const peers = this._aiPeers || [];
      const accepted = peers.find((p) => p.status === 'accepted');
      if (!accepted) {
        this._renderAiView('当前没有已生效的互联');
        return;
      }
      const res = await this.client.disconnectAiPeer(accepted.ip, this.currentUser.id);
      if (res.error) { this._renderAiView(res.error); return; }
      await this._showAiView();
      this._appendSystemMsg('✓ 已断开与 ' + accepted.ip + ' 的 OpenClaw 互联');
      return;
    }
    if (name === 'I' || name === 'i') {
      // 机器互联：输入目标机器 IP
      const W = this._screenW();
      const H = this._screenH();
      const cx = Math.max(0, Math.floor((W - 56) / 2));
      const cy = Math.max(0, Math.floor((H - 14) / 2));
      this._put(cx + 2, cy + 9, ' 输入目标机器 IP:', 'white');
      const ip = await this._input({ x: cx + 20, y: cy + 9, width: 30, cancelable: true });
      if (!ip || !ip.trim()) { this._renderAiView(); return; }
      this._put(cx + 2, cy + 10, ' 目标 Gateway Token（可留空）:', 'white');
      const token = await this._input({ x: cx + 31, y: cy + 10, width: 20, cancelable: true });
      if (token === null) { this._renderAiView(); return; }
      const res = await this.client.interconnectOpenClaw(ip.trim(), token.trim() || undefined);
      this._renderAiView(res.error ? res.error : (res.message || '请求已发送'));
      return;
    }
    if (name === 'ENTER') {
      const st = this._aiStatus || {};
      const oc = st.openclaw || {};
      if (!oc.running) {
        this._renderAiView('未检测到本机 OpenClaw，请先启动 OpenClaw gateway');
        return;
      }
      if (st.account) {
        const idLabel = st.account.display_id || ('openclaw-' + st.account.ip + '-?');
        this._renderAiView('AI 助理已注册：' + st.account.username + ' [' + idLabel + ']');
        return;
      }
      const W = this._screenW();
      const H = this._screenH();
      const cx = Math.max(0, Math.floor((W - 56) / 2));
      const cy = Math.max(0, Math.floor((H - 14) / 2));
      this._put(cx + 2, cy + 9, ' 输入名称:', 'white');
      const val = await this._input({ x: cx + 13, y: cy + 9, width: 36, cancelable: true });
      if (!val || !val.trim()) { this._renderAiView(); return; }
      const res = await this.client.registerAi(val.trim(), this.currentUser ? this.currentUser.id : null);
      if (res.error) {
        this._renderAiView('注册失败: ' + res.error);
        return;
      }
      this._aiStatus = { openclaw: { running: true }, account: res.user };
      const idLabel = res.user.display_id || ('openclaw-' + res.user.ip + '-?');
      this._renderAiView('✓ AI 助理已注册：' + res.user.username + ' [' + idLabel + ']');
      // 注册后自动加为好友，刷新列表
      this._refreshFriendsList();
      return;
    }
    // ESC 由 _doEsc 统一处理
  },

async _showGroupCreateView() {
    try {
      const res = await this.client.getFriends(this.currentUser.id);
      this._gcFriends = Array.isArray(res) ? res : [];
    } catch { this._gcFriends = []; }
    this._gcIndex = 0;
    this._gcSelected = new Set();
    this._uiMode = 'groupcreate';
    term.hideCursor(true);
    this._renderGroupCreateView();
  },

_renderGroupCreateView(errMsg) {
    this._drawFull();
    const W = this._screenW();
    const H = this._screenH();
    const cx = Math.max(0, Math.floor((W - 56) / 2));
    const cy = Math.max(0, Math.floor((H - 14) / 2));
    this._box(cx, cy, 56, 14);
    this._put(cx + 2, cy + 1, ' 创建群聊   ↑↓选择  Enter选中/撤销  C确认创建  ESC返回', 'brightCyan');
    this._put(cx + 2, cy + 2, '\u2500'.repeat(52), 'gray');

    if (this._gcFriends.length === 0) {
      this._put(cx + 2, cy + 4, ' 暂无好友，请先添加好友', 'yellow');
    } else {
      const start = Math.max(0, Math.min(this._gcIndex - 3, this._gcFriends.length - 8));
      const end = Math.min(this._gcFriends.length, start + 8);
      for (let i = start; i < end; i++) {
        const f = this._gcFriends[i];
        const y = cy + 3 + (i - start);
        const checked = this._gcSelected.has(Number(f.id)) ? '✓' : ' ';
        const style = i === this._gcIndex ? 'brightWhite.bgBlue' : 'white';
        this._put(cx + 2, y, ' [' + checked + '] ' + f.username + ' (#' + f.id + ')', style);
      }
      if (this._gcFriends.length > 8) {
        this._put(cx + 2, cy + 11, ' 显示 ' + (start + 1) + '-' + end + ' / 共 ' + this._gcFriends.length + ' 位好友', 'gray');
      }
    }
    const tip = ' 已选 ' + this._gcSelected.size + ' 人，按 C 创建群聊';
    this._put(cx + 2, cy + 13, errMsg ? '⚠ ' + errMsg : tip, errMsg ? 'red' : 'gray');
  },

async _handleGroupCreateKey(name) {
    if (name === 'UP') {
      if (this._gcIndex > 0) { this._gcIndex--; this._renderGroupCreateView(); }
      return;
    }
    if (name === 'DOWN') {
      if (this._gcIndex < this._gcFriends.length - 1) { this._gcIndex++; this._renderGroupCreateView(); }
      return;
    }
    if (name === 'ENTER') {
      const f = this._gcFriends[this._gcIndex];
      if (!f) return;
      const id = Number(f.id);
      if (this._gcSelected.has(id)) this._gcSelected.delete(id);
      else this._gcSelected.add(id);
      this._renderGroupCreateView();
      return;
    }
    if (name === 'C' || name === 'c') {
      if (this._gcSelected.size === 0) {
        this._renderGroupCreateView('请至少选中一位好友');
        return;
      }
      // 输入群名
      const W = this._screenW();
      const H = this._screenH();
      const cx = Math.max(0, Math.floor((W - 56) / 2));
      const cy = Math.max(0, Math.floor((H - 14) / 2));
      this._put(cx + 2, cy + 11, ' 输入群名称:', 'white');
      const name = await this._input({ x: cx + 15, y: cy + 11, width: 36, cancelable: true });
      if (!name || !name.trim()) { this._renderGroupCreateView(); return; }
      const memberIds = Array.from(this._gcSelected);
      const res = await this.client.createGroup(name.trim(), this.currentUser.id, memberIds);
      if (res.error) {
        this._renderGroupCreateView('创建失败: ' + res.error);
        return;
      }
      this._uiMode = 'select';
      this._drawFull();
      this._drawLayout();
      this._appendSystemMsg('✓ 群聊已创建: #' + res.group.id + ' ' + res.group.name + '（' + memberIds.length + ' 位成员）');
      this._refreshFriendsList();
      return;
    }
    // ESC 由 _doEsc 统一处理
  },

_showHelpView() {
    this._uiMode = 'help';
    this._drawFull();
    const W = this._screenW();
    const H = this._screenH();
    const cx = Math.max(0, Math.floor((W - 56) / 2));
    const cy = Math.max(0, Math.floor((H - 16) / 2));
    this._box(cx, cy, 56, 16);
    this._put(cx + 2, cy + 1, ' 快捷键列表   ESC 返回', 'brightCyan');
    this._put(cx + 2, cy + 2, '\u2500'.repeat(52), 'gray');
    const keys = [
      '← →         切换 好友/群聊 标签',
      '↑ ↓        列表中选择',
      'Enter       确认 / 进入聊天 / 选中',
      'Ctrl+E      输入命令',
      'ESC         返回 / 退出',
      'R           好友请求',
      'W           AI 助理（注册/Workspace）',
      'G           创建群聊',
      'H           本快捷键列表',
      'Ctrl+C      退出程序',
    ];
    for (let i = 0; i < keys.length; i++) {
      this._put(cx + 2, cy + 3 + i, ' ' + keys[i], 'white');
    }
    this._put(cx + 2, cy + 14, ' 命令: /help 查看全部斜杠命令', 'gray');
    term.hideCursor(true);
  },

async _refreshReqList() {
    try {
      const res = await this.client.getPendingRequests(this.currentUser.id);
      this._reqList = Array.isArray(res) ? res : [];
    } catch { this._reqList = []; }
    if (this._reqIndex >= this._reqList.length) this._reqIndex = Math.max(0, this._reqList.length - 1);
    this._refreshPendingCount();
    try { this.friends = await this.client.getFriends(this.currentUser.id); } catch {}
    this._renderRequestsView();
  }
};
