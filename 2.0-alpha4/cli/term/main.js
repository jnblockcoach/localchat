const termkit = require('terminal-kit');
const term = termkit.terminal;

module.exports = {
_showMainScreen() {
    this._inMainScreen = true;
    this._disableCtrlCExit();
    this._uiMode = 'select';
    this._selectStage = 'tab';
    this._drawFull();
    this._drawLayout();
    this._startKeyHandler();
    // 进入主界面时检查待处理好友请求并提示
    this._refreshPendingCount();
    term.hideCursor(true);
  },

async _refreshPendingCount() {
    try {
      const res = await this.client.getPendingRequests(this.currentUser.id);
      const n = Array.isArray(res) ? res.length : 0;
      if (n !== this.pendingRequests) {
        this.pendingRequests = n;
        // 请求视图模式由视图自身重绘，避免覆盖
        if (this._uiMode !== 'requests') {
          this._drawStatusBar();
          this._drawChatArea();
        }
      }
    } catch {}
  },

_drawLayout() {
    this._drawHeader();
    this._drawSidebar();
    this._drawChatArea();
    this._drawInputBar();
    this._drawStatusBar();
    this._setCursorToInput();
  },

_drawHeader() {
    if (this._uiMode === 'requests' || this._uiMode === 'ai' || this._uiMode === 'groupcreate' || this._uiMode === 'help') return;
    const W = this._screenW();
    this._eraseLine(0);
    const title = ' Chater';
    const user = this.currentUser
      ? ' | ' + this.currentUser.username + ' (#' + this.currentUser.id + ')'
      : '';
    const ctx = this.currentChatType === 'friend'
      ? ' | > 私聊 #' + this.currentChatId
      : this.currentChatType === 'group'
        ? ' | > 群聊 #' + this.currentChatId
        : '';
    // 超长昵称时填充宽度最小为 0，避免 repeat 负数崩溃
    const pad = Math.max(0, W - title.length - user.length - ctx.length);
    this._put(0, 0, title + user + ctx + ' '.repeat(pad), 'brightCyan');
    this._put(0, 1, '\u2500'.repeat(W), 'gray');
  },

_drawSidebar() {
    if (this._uiMode === 'requests' || this._uiMode === 'ai' || this._uiMode === 'groupcreate' || this._uiMode === 'help') return;
    const W = this._sidebarW();
    const H = this._screenH();

    // Clear entire sidebar area + separator column
    for (let y = 2; y < H - 3; y++) {
      term.moveTo(0, y);
      term.eraseLine();
      term(' '.repeat(W + 1));
    }

    // Vertical separator
    for (let y = 2; y < H - 3; y++) {
      this._put(W, y, '\u2502', 'gray');
    }

    // Tab bar（选择模式时高亮当前阶段的选中标签）
    const tabHighlight = this._selectStage === 'tab' ? 'brightWhite.bgCyan' : 'brightWhite';
    this._put(1, 2,
      this.currentTab === 'friends' ? '[好友]' : ' 好友 ',
      this.currentTab === 'friends' ? tabHighlight : 'white');
    this._put(8, 2,
      this.currentTab === 'groups' ? '[群聊]' : ' 群聊 ',
      this.currentTab === 'groups' ? tabHighlight : 'white');

    // Separator under tabs
    this._put(0, 3, '\u2500'.repeat(W), 'gray');

    const items = this.currentTab === 'friends' ? this.friends : this.groups;
    const maxItems = H - 7;

    if (this.contactIndex >= items.length) this.contactIndex = Math.max(0, items.length - 1);
    if (this.contactIndex < 0) this.contactIndex = 0;

    for (let i = 0; i < Math.min(items.length, maxItems); i++) {
      const y = 4 + i;
      this._put(0, y, ' '.repeat(W), 'white');
      const prefix = i === this.contactIndex ? '>' : ' ';
      // 列表阶段：选中项反色高亮
      const itemStyle = i === this.contactIndex && this._selectStage === 'list'
        ? 'brightWhite.bgBlue'
        : i === this.contactIndex ? 'brightWhite' : 'white';

      if (this.currentTab === 'friends') {
        const online = this.onlineUsers.has(Number(items[i].id));
        const dot = online ? '●' : '○';
        const dotColor = online ? 'green' : 'gray';
        this._put(1, y, prefix, 'brightCyan');
        this._put(3, y, dot, dotColor);
        this._put(5, y, items[i].username, itemStyle);
      } else {
        const g = items[i];
        this._put(1, y, prefix + ' ' + g.name, itemStyle);
        // R25：中文/全角名称按显示宽度定位
        this._put(this._displayWidth(g.name) + 4, y, '(' + g.member_count + ')', 'gray');
      }
    }

    // 绘制完成后把光标移回输入栏，避免停在侧栏文字后面
    this._setCursorToInput();
  },

_drawChatArea() {
    const W = this._screenW();
    const sideW = this._sidebarW();
    const chatW = W - sideW - 1;
    const H = this._screenH();

    for (let y = 2; y < H - 3; y++) {
      this._put(sideW + 1, y, ' '.repeat(Math.max(0, chatW - 1)));
    }

    // 顶部横幅：常驻显示好友请求入口（N=0 灰色，N>0 黄色）
    const startY = 3;
    if (this.pendingRequests > 0) {
      this._put(sideW + 2, 2, '📩 收到 ' + this.pendingRequests + ' 条好友请求  [R]查看详情', 'yellow');
    } else {
      this._put(sideW + 2, 2, '📩 好友请求: 0  [R]查看', 'gray');
    }

    if (this.currentChatType && this.currentChatId) {
      const visible = this.chatMessages.slice(-(H - 6));
      for (let i = 0; i < visible.length; i++) {
        const y = startY + i;
        if (y >= H - 4) break;
        const msg = visible[i];
        const text = msg.text.slice(0, Math.max(1, chatW - 2));
        this._put(sideW + 2, y, text, msg.color || 'white');
      }
    } else if (this.chatMessages.length > 0) {
      const visible = this.chatMessages.slice(-(H - 6));
      for (let i = 0; i < visible.length; i++) {
        const y = startY + i;
        if (y >= H - 4) break;
        const msg = visible[i];
        const text = msg.text.slice(0, Math.max(1, chatW - 2));
        this._put(sideW + 2, y, text, msg.color || 'white');
      }
    } else {
      this._put(sideW + 2, Math.floor(H / 2) - 1, '选择好友或群聊开始聊天', 'gray');
      this._put(sideW + 2, Math.floor(H / 2), '/msg <ID>  打开私聊', 'gray');
      this._put(sideW + 2, Math.floor(H / 2) + 1, '/groupmsg <ID>  打开群聊', 'gray');
    }
  },

_drawInputBar() {
    if (this._uiMode === 'requests' || this._uiMode === 'ai' || this._uiMode === 'groupcreate' || this._uiMode === 'help') return;
    const H = this._screenH();
    const W = this._screenW();

    this._eraseLine(H - 2);
    this._put(0, H - 2, '\u2500'.repeat(W), 'gray');
    this._eraseLine(H - 1);

    if (this._uiMode === 'select') {
      // 选择模式：仅提示按 H 查看快捷键
      if (this._selectStage === 'list') {
        const items = this.currentTab === 'friends' ? this.friends : this.groups;
        if (items.length === 0) {
          this._put(1, H - 1, (this.currentTab === 'friends' ? '暂无好友 ' : '暂无群聊 ') + '按 H 查看快捷键', 'yellow');
          return;
        }
      }
      this._put(1, H - 1, '按 H 查看快捷键', 'gray');
    } else {
      this._put(1, H - 1, '> ' + this.inputBuffer, 'white');
    }
  },

_drawStatusBar() {
    if (this._uiMode === 'requests' || this._uiMode === 'ai' || this._uiMode === 'groupcreate' || this._uiMode === 'help') return;
    const H = this._screenH();
    if (H <= 3) return;
    const online = this.onlineUsers.size;
    const conn = this.client.ws && this.client.ws.readyState === 1;
    this._eraseLine(H - 3);
    this._put(0, H - 3, ' '.repeat(this._screenW()));
    let info = '在线:' + online + '  ' + (conn ? '●已连接' : '○断开');
    if (this.pendingRequests > 0) {
      info += '  📩请求:' + this.pendingRequests;
    }
    info += this._uiMode === 'select'
      ? '  [选择] 按 H 查看快捷键'
      : '  [输入] 按 H 查看快捷键';
    this._put(1, H - 3, info, this.pendingRequests > 0 ? 'yellow' : 'gray');

    // 绘制完成后把光标移回输入栏，避免停在状态栏文字后面
    this._setCursorToInput();
  },

_appendChatMsg(sender, content, time, isSelf) {
    const color = isSelf ? 'yellow' : 'brightWhite';
    const text = '[' + time + '] ' + sender + ': ' + content;
    this.chatMessages.push({ text, color });
    if (this.chatMessages.length > 500) this.chatMessages = this.chatMessages.slice(-500);
    // 视图模式（好友请求/AI助理）：只入缓冲区，不重绘主界面（避免破坏视图）
    if (this._uiMode === 'requests' || this._uiMode === 'ai' || this._uiMode === 'groupcreate' || this._uiMode === 'help') return;
    this._drawChatArea();
    this._drawInputBar();
    this._setCursorToInput();
  },

_appendSystemMsg(content) {
    this.chatMessages.push({ text: content, color: 'gray' });
    if (this.chatMessages.length > 500) this.chatMessages = this.chatMessages.slice(-500);
    // 视图模式（好友请求/AI助理）：只入缓冲区，不重绘主界面（避免破坏视图）
    if (this._uiMode === 'requests' || this._uiMode === 'ai' || this._uiMode === 'groupcreate' || this._uiMode === 'help') return;
    this._drawChatArea();
    this._drawInputBar();
    this._setCursorToInput();
  },

_appendErrorMsg(content) {
    this.chatMessages.push({ text: content, color: 'red' });
    if (this.chatMessages.length > 500) this.chatMessages = this.chatMessages.slice(-500);
    // 视图模式（好友请求/AI助理）：只入缓冲区，不重绘主界面（避免破坏视图）
    if (this._uiMode === 'requests' || this._uiMode === 'ai' || this._uiMode === 'groupcreate' || this._uiMode === 'help') return;
    this._drawChatArea();
    this._drawInputBar();
    this._setCursorToInput();
  },

_handleSelectKey(name) {
    // R: 打开好友请求详情视图（顶部横幅有标注）
    if (name === 'R' || name === 'r') {
      this._showRequestsView();
      return;
    }

    // W: 打开 AI 助理注册视图
    if (name === 'W' || name === 'w') {
      this._showAiView();
      return;
    }

    // G: 打开创建群聊视图
    if (name === 'G' || name === 'g') {
      this._showGroupCreateView();
      return;
    }

    // H: 打开快捷键列表
    if (name === 'H' || name === 'h') {
      this._showHelpView();
      return;
    }

    if (name === 'LEFT' || name === 'RIGHT' || name === 'TAB') {
      this.currentTab = this.currentTab === 'friends' ? 'groups' : 'friends';
      this.contactIndex = 0;
      this._selectStage = 'tab';
      this._drawSidebar();
      this._drawInputBar();
      return;
    }

    if (this._selectStage === 'tab') {
      if (name === 'ENTER') {
        this._selectStage = 'list';
        this._drawSidebar();
        this._drawInputBar();
      }
      return;
    }

    // list 阶段
    if (name === 'UP') {
      if (this.contactIndex > 0) {
        this.contactIndex--;
        this._drawSidebar();
      }
      return;
    }

    if (name === 'DOWN') {
      const items = this.currentTab === 'friends' ? this.friends : this.groups;
      if (this.contactIndex < items.length - 1) {
        this.contactIndex++;
        this._drawSidebar();
      }
      return;
    }

    if (name === 'ENTER') {
      const items = this.currentTab === 'friends' ? this.friends : this.groups;
      const type = this.currentTab === 'friends' ? 'friend' : 'group';
      if (items.length > 0 && this.contactIndex < items.length) {
        const item = items[this.contactIndex];
        this.currentChatType = type;
        this.currentChatId = item.id;
        this.chatMessages = [];
        this._loadChatHistory(type, item.id);
        this._uiMode = 'input';
        this._drawStatusBar();
        this._drawHeader();
        this._drawChatArea();
        this._drawInputBar();
        this._setCursorToInput();
        term.hideCursor(false);
      }
      return;
    }
  },

_doEsc() {
    if (this._uiMode === 'requests' || this._uiMode === 'ai' || this._uiMode === 'groupcreate' || this._uiMode === 'help') {
      // AI 视图的 workspace 子视图：ESC 先回 AI 视图（L1）
      if (this._uiMode === 'ai' && this._wsView) {
        this._wsView = false;
        this._renderAiView();
        return;
      }
      // 其他视图：返回主界面并完整重绘（侧栏/聊天区/横幅）
      this._uiMode = 'select';
      this._drawFull();
      this._drawLayout();
      term.hideCursor(true);
      return;
    }

    if (this._uiMode === 'select') {
      // 选择模式：列表阶段返回标签阶段
      if (this._selectStage === 'list') {
        this._selectStage = 'tab';
        this._drawSidebar();
        this._drawInputBar();
      }
      return;
    }

    if (this.inputBuffer.length > 0) {
      // 清空输入
      this.inputBuffer = '';
      this._drawInputBar();
      this._setCursorToInput();
    } else if (this.currentChatType && this.currentChatId) {
      // 退出当前对话，回到选择模式（列表阶段，可继续上下选择）
      this.currentChatType = null;
      this.currentChatId = null;
      this.chatMessages = [];
      this._uiMode = 'select';
      this._selectStage = 'list';
      this._drawStatusBar();
      this._drawHeader();
      this._drawChatArea();
      this._drawInputBar();
      term.hideCursor(true);
    } else {
      // 无对话无输入：回到选择模式
      this._uiMode = 'select';
      this._drawStatusBar();
      this._drawInputBar();
      term.hideCursor(true);
    }
  },

_enterInputMode() {
    if (this._uiMode === 'input') return;
    this._uiMode = 'input';
    // 确保侧栏完整渲染（防御任何残留状态）
    this._drawSidebar();
    this._drawStatusBar();
    this._drawInputBar();
    this._setCursorToInput();
    term.hideCursor(false);
  },

_startKeyHandler() {
    if (this._keyStarted) return;
    this._keyStarted = true;
    term.grabInput(true);
    term.on('key', (name, matches, data) => {
      if (name === 'CTRL_C') { this._exit(); return; }

      // Ctrl+E: 从选择模式进入命令/输入模式（视图模式下忽略，避免界面冻结）
      if (name === 'CTRL_E') {
        if (this._uiMode === 'select') this._enterInputMode();
        return;
      }

      // ESC: 退出命令模式 / 退出当前对话 / 逐级返回
      if (name === 'ESCAPE') {
        this._doEsc();
        return;
      }

      // 好友请求视图：↑↓选择  Y接受 N拒绝  ESC返回
      if (this._uiMode === 'requests') {
        this._handleRequestsKey(name);
        return;
      }

      // AI 助理视图：Enter 注册  ESC返回
      if (this._uiMode === 'ai') {
        this._handleAiKey(name);
        return;
      }

      // 创建群聊视图：↑↓选择 Enter选中/撤销 C确认 ESC返回
      if (this._uiMode === 'groupcreate') {
        this._handleGroupCreateKey(name);
        return;
      }

      // 快捷键列表视图
      if (this._uiMode === 'help') {
        if (name === 'ESCAPE' || name === 'H' || name === 'h') {
          this._uiMode = 'select';
          this._drawFull();
          this._drawLayout();
          term.hideCursor(true);
        }
        return;
      }

      // 选择模式：方向键/Enter 导航，不处理字符输入
      if (this._uiMode === 'select') {
        this._handleSelectKey(name);
        return;
      }

      // ===== 输入模式（聊天消息 / 斜杠命令）=====

      if (name === 'ENTER') {
        if (this.inputBuffer.trim()) {
          this._submitInput();
        } else {
          this._drawInputBar();
          this._setCursorToInput();
        }
        return;
      }

      if (name === 'BACKSPACE' || name === 'DELETE') {
        if (this.inputBuffer.length > 0) {
          this.inputBuffer = this.inputBuffer.slice(0, -1);
          this._drawInputBar();
          this._setCursorToInput();
        }
        return;
      }

      // Printable characters (including Chinese, Unicode)
      if (data) {
        const controlKeys = ['ENTER', 'BACKSPACE', 'DELETE', 'TAB', 'ESCAPE',
          'UP', 'DOWN', 'LEFT', 'RIGHT', 'HOME', 'END', 'PAGE_UP', 'PAGE_DOWN',
          'CTRL_C', 'CTRL_E', 'CTRL_T', 'CTRL_R', 'CTRL_S', 'INSERT'];
        if (controlKeys.includes(name)) return;

        const code = typeof data.code === 'number' ? data.code : 0;
        const seq = data.sequence || '';
        let ch = null;
        if (code > 31) ch = String.fromCharCode(code);
        else if (name && name.length === 1 && name.charCodeAt(0) > 31) ch = name;
        else if (seq.length > 0 && !seq.startsWith('\x1b') && !seq.startsWith('\x7f') && seq.charCodeAt(0) > 31) ch = seq;

        if (ch) {
          this.inputBuffer += ch;
          this._drawInputBar();
          this._setCursorToInput();
        }
        return;
      }
    });

    // Handle terminal resize
    term.on('resize', () => {
      this._drawLayout();
    });
  }
};
