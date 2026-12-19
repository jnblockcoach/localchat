const termkit = require('terminal-kit');
const term = termkit.terminal;

module.exports = {
async run() {
    term.fullscreen(true);
    term.grabInput(true);
    term.clear();
    term.hideCursor(false);
    this._drawFull();

    // 登录/注册界面窗口缩放时自动重绘（防抖），避免登录框错位
    this._resizeRefreshing = false;
    term.on('resize', () => {
      if (!this._inMainScreen && !this._resizeRefreshing) {
        this._resizeRefreshing = true;
        setTimeout(() => {
          this._resizeRefreshing = false;
          this._loginFlow();
        }, 200);
      }
    });

    await this._loginFlow();
  },

async _loginFlow() {
    this.client.wsConnect();
    this._enableCtrlCExit();

    const CW = 56;
    const CH = 16;
    const cx = Math.max(0, Math.floor((this._screenW() - CW) / 2));
    const cy = Math.max(0, Math.floor((this._screenH() - CH) / 2));

    this._drawFull();
    this._box(cx, cy, CW, CH);

    this._put(cx + 2, cy + 1, ' LocalChat - 命令行客户端 ', 'brightCyan');
    this._put(cx + 2, cy + 2, '\u2500'.repeat(CW - 4), 'gray');

    let ipUsers = [];
    let serverOk = false;
    try {
      const res = await this.client.getUsersByIp();
      if (Array.isArray(res)) {
        serverOk = true;
        ipUsers = res;
        // 服务器连接成功，通知外层记住该地址（仅成功才保存，避免错误配置残留）
        if (this.onServerReachable) this.onServerReachable();
      }
    } catch {}
    this._ipUsers = ipUsers;

    // 服务器可达性：可达显示地址，不可达明确提示并提供恢复路径
    if (serverOk) {
      this._put(cx + 2, cy + 3, ' 服务器: ' + this.client.wsUrl, 'gray');
    } else {
      this._put(cx + 2, cy + 3, ' 服务器: ' + this.client.wsUrl + '  ⚠ 无法连接', 'red');
      this._put(cx + 2, cy + CH - 4, ' ⚠ 未检测到服务器：可扫描局域网或手动修改地址', 'yellow');
    }

    // 菜单固定项 6 个（3 基础 + 扫描 + 改地址 + 退出），账号项最多 4 个，避免菜单超高溢出
    const MAX_IP_USERS = 4;
    const shownUsers = ipUsers.slice(0, MAX_IP_USERS);
    if (ipUsers.length > MAX_IP_USERS) {
      this._put(cx + 2, cy + CH - 4, ' 本机共 ' + ipUsers.length + ' 个账号，此处显示前 ' + MAX_IP_USERS + ' 个，其余可用ID登录', 'yellow');
    }

    const items = [
      '1. 创建新账号',
      '2. 用ID登录',
      '3. 用昵称查找登录',
    ];
    for (const u of shownUsers) {
      const idLabel = u.is_ai ? (u.display_id || ('openclaw-' + u.ip + '-?')) : (u.ip + '-' + (u.ip_index || '?'));
      items.push('  登录 ' + u.username + ' (#' + u.id + ') [' + idLabel + ']');
    }
    items.push('4. 扫描局域网服务器');
    items.push('5. 修改服务器地址');
    items.push('Q. 退出');

    this._put(cx + 2, cy + CH - 2, ' 箭头选择, Enter 确认, ESC 退出', 'gray');

    const idx = await this._menu(items, {
      x: cx + 3,
      y: cy + 4,
      style: term.white,
      selectedStyle: term.brightWhite.bgCyan,
      itemMaxWidth: CW - 8,
      top: cy + 3,
      height: CH - 6,
    });

    // Ensure terminal is ready for next input
    term.grabInput(true);

    if (idx < 0 || idx === items.length - 1) {
      this._exit();
      return;
    }

    const accountStart = 3;
    const scanIdx = accountStart + shownUsers.length;
    const addrIdx = scanIdx + 1;

    if (idx === 0) {
      await this._doRegister(cx, cy, CW);
    } else if (idx === 1) {
      await this._doLoginById(cx, cy, CW);
    } else if (idx === 2) {
      await this._doLoginBySearch(cx, cy, CW);
    } else if (idx >= accountStart && idx < scanIdx) {
      await this._loginAs(shownUsers[idx - accountStart].id);
    } else if (idx === scanIdx) {
      await this._doScanServer();
    } else if (idx === addrIdx) {
      await this._doChangeServer();
    } else {
      await this._loginFlow();
    }
  },

async _doScanServer() {
    this._drawFull();
    const x = Math.max(0, Math.floor(this._screenW() / 2) - 22);
    const y = Math.max(0, Math.floor(this._screenH() / 2) - 2);
    this._put(x, y, '正在扫描局域网 (子网 1-254 并行探测)...', 'brightCyan');
    this._put(x, y + 1, '端口: 3000 / ' + this._clientPort() + '  请稍候...', 'gray');

    let found = [];
    try {
      const { scanLocalServers } = require('../scan');
      found = await scanLocalServers({ ports: [3000, this._clientPort()] });
    } catch { found = []; }

    if (found.length === 0) {
      this._put(x, y + 3, '未发现局域网 LocalChat 服务器', 'yellow');
      this._put(x, y + 4, '请确认服务器已启动 (npm start)', 'gray');
      await this._sleep(2000);
      await this._loginFlow();
      return;
    }

    this._drawFull();
    this._put(x, y - 1, '发现 ' + found.length + ' 台服务器，选择连接 (ESC 返回):', 'brightCyan');
    this._put(x, y, '\u2500'.repeat(44), 'gray');
    const items = found.map((f) => '  ' + f.ip + ':' + f.port);
    const sel = await this._menu(items, {
      x: x + 2,
      y: y + 1,
      style: term.white,
      selectedStyle: term.brightWhite.bgCyan,
      itemMaxWidth: 44,
    });
    if (sel >= 0 && sel < found.length) {
      const srv = found[sel];
      this.client.setServer(srv.ip, srv.port, false);
      this._put(x, y + found.length + 3, '已切换到 http://' + srv.ip + ':' + srv.port, 'green');
      await this._sleep(1000);
    }
    await this._loginFlow();
  },

async _doChangeServer() {
    this._drawFull();
    const CW = 56;
    const CH = 9;
    const cx = Math.max(0, Math.floor((this._screenW() - CW) / 2));
    const cy = Math.max(0, Math.floor((this._screenH() - CH) / 2));
    this._box(cx, cy, CW, CH);
    this._put(cx + 3, cy + 1, '修改服务器地址', 'brightCyan');
    this._put(cx + 3, cy + 2, '\u2500'.repeat(CW - 6), 'gray');
    this._put(cx + 3, cy + 4, '输入地址(host:port 或 URL):', 'white');
    this._put(cx + 3, cy + 6, 'ESC 返回', 'gray');

    const val = await this._input({ x: cx + 34, y: cy + 4, width: CW - 36, cancelable: true });
    if (!val || !val.trim()) { await this._loginFlow(); return; }

    const raw = val.trim();
    let host = raw;
    let port = 3000;
    let tls = this.client.tls;
    if (/^https?:\/\//i.test(raw)) {
      const url = new URL(raw);
      host = url.hostname;
      port = parseInt(url.port, 10) || (url.protocol === 'https:' ? 443 : 80);
      tls = url.protocol === 'https:';
    } else if (raw.includes(':')) {
      const parts = raw.split(':');
      host = parts[0];
      port = parseInt(parts[1], 10) || 3000;
    }
    this.client.setServer(host, port, tls);
    this._put(cx + 3, cy + 7, '已切换至 ' + (tls ? 'https' : 'http') + '://' + host + ':' + port + ' (连接成功后自动保存)', 'green');
    await this._sleep(1200);
    await this._loginFlow();
  },

async _doRegister(cx, cy, CW) {
    this._drawFull();
    this._box(cx, cy, CW, 9);
    this._put(cx + 3, cy + 1, '创建新账号', 'brightCyan');
    this._put(cx + 3, cy + 2, '\u2500'.repeat(CW - 6), 'gray');
    this._put(cx + 3, cy + 4, '输入昵称:', 'white');
    this._put(cx + 3, cy + 6, 'ESC 返回', 'gray');

    const username = await this._input({
      x: cx + 14,
      y: cy + 4,
      width: CW - 16,
      cancelable: true,
    });
    if (!username || !username.trim()) { await this._loginFlow(); return; }

    const result = await this.client.register(username.trim());
    if (result.error) {
      this._put(cx + 3, cy + 7, '错误: ' + result.error, 'red');
      await this._sleep(2000);
      await this._loginFlow();
      return;
    }

    // Registration returned user data directly — no need to call login again
    const user = result.user;
    this.currentUser = user;
    this.client.user = user;
    this.client.wsAuth();

    try { this.friends = await this.client.getFriends(user.id); } catch { this.friends = []; }
    try { this.groups = await this.client.getGroups(user.id); } catch { this.groups = []; }

    this._put(cx + 3, cy + 7, '注册成功! 账号: ' + user.ip + '-' + (user.ip_index || '?') + '  ID: ' + user.id + '  进入聊天...', 'green');
    await this._sleep(2000);
    this._showMainScreen();
  },

async _doLoginById(cx, cy, CW) {
    this._drawFull();
    this._box(cx, cy, CW, 9);
    this._put(cx + 3, cy + 1, '用ID登录', 'brightCyan');
    this._put(cx + 3, cy + 2, '\u2500'.repeat(CW - 6), 'gray');
    this._put(cx + 3, cy + 4, '输入ID:', 'white');
    this._put(cx + 3, cy + 6, 'ESC 返回', 'gray');

    const val = await this._input({
      x: cx + 12,
      y: cy + 4,
      width: CW - 14,
      cancelable: true,
    });
    if (!val || !val.trim()) { await this._loginFlow(); return; }
    const id = parseInt(val.trim());
    if (!id) {
      this._put(cx + 3, cy + 7, '无效ID', 'red');
      await this._sleep(2000);
      await this._loginFlow();
      return;
    }
    await this._loginAs(id);
  },

async _doLoginBySearch(cx, cy, CW) {
    this._drawFull();
    this._box(cx, cy, CW, 9);
    this._put(cx + 3, cy + 1, '用昵称查找登录', 'brightCyan');
    this._put(cx + 3, cy + 2, '\u2500'.repeat(CW - 6), 'gray');
    this._put(cx + 3, cy + 4, '输入昵称:', 'white');
    this._put(cx + 3, cy + 6, 'ESC 返回', 'gray');

    const q = await this._input({
      x: cx + 14,
      y: cy + 4,
      width: CW - 16,
      cancelable: true,
    });
    if (!q || !q.trim()) { await this._loginFlow(); return; }

    const results = await this.client.searchUsers(q.trim());
    if (!Array.isArray(results) || results.length === 0) {
      this._put(cx + 3, cy + 7, '未找到匹配账号或服务器不可用', 'yellow');
      await this._sleep(2000);
      await this._loginFlow();
      return;
    }

    this._drawFull();
    this._put(cx, cy, '选择账号', 'brightCyan');
    this._put(cx, cy + 1, '\u2500'.repeat(30), 'gray');
    const items = results.map((u) => '  #' + u.id + '  ' + u.username + '  (' + u.ip + ')');
    const sel = await this._menu(items, {
      x: cx + 2,
      y: cy + 2,
      style: term.white,
      selectedStyle: term.brightWhite.bgCyan,
      itemMaxWidth: 48,
    });
    if (sel >= 0 && sel < results.length) await this._loginAs(results[sel].id);
    else await this._loginFlow();
  },

async _loginAs(id) {
    this._drawFull();
    const x = Math.floor(this._screenW() / 2) - 12;
    const y = Math.floor(this._screenH() / 2);
    this._put(x, y, '正在登录...', 'brightCyan');

    const result = await this.client.login(id);
    if (result.error) {
      this._put(x, y + 2, '登录失败: ' + result.error, 'red');
      await this._sleep(1500);
      await this._loginFlow();
      return;
    }

    this.currentUser = result.user;
    this.client.user = result.user;
    this.client.wsAuth();

    this._put(x, y, '已登录: ' + result.user.username + ' (#' + result.user.id + ')', 'green');
    await this._sleep(1000);

    try { this.friends = await this.client.getFriends(this.currentUser.id); } catch { this.friends = []; }
    try { this.groups = await this.client.getGroups(this.currentUser.id); } catch { this.groups = []; }

    this._showMainScreen();
  }
};
