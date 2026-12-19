#!/usr/bin/env node

// LocalChat 命令行便携版：仅好友对话与添加好友
const readline = require('readline');
const os = require('os');
const path = require('path');
const fs = require('fs');
const Client = require('./client');

const CONFIG_PATH =
  process.env.LOCALCHAT_PORTABLE_CONFIG || path.join(os.homedir(), '.localchat-portable', 'config.json');

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch {}
  return { server: '127.0.0.1', port: 3000 };
}

function saveConfig(data) {
  try {
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify({ ...loadConfig(), ...data }, null, 2));
  } catch {}
}

function showHelp() {
  console.log(`
  LocalChat 命令行便携版
  ======================
  仅保留好友对话与添加好友，是完整命令行版的简单版本。

  用法:
    localchat-portable                     连接 localhost:3000
    localchat-portable --server <host>     指定服务器地址
    localchat-portable --port <port>       指定端口
    localchat-portable --server <host:port>  同时指定地址和端口
    localchat-portable --server https://host:port  使用 HTTPS/WSS
    localchat-portable --tls               使用 HTTPS/WSS（配合 --server）
    localchat-portable --help              显示帮助

  示例:
    localchat-portable
    localchat-portable --server 192.168.1.100
    localchat-portable --server 192.168.1.100:3000
    localchat-portable --server https://192.168.1.100:3443
  `);
}

function parseServerAddress(value, currentTls = false) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) {
    const url = new URL(raw);
    let host = url.hostname;
    if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
    return {
      server: host,
      port: parseInt(url.port, 10) || (url.protocol === 'https:' ? 443 : 80),
      tls: url.protocol === 'https:',
    };
  }
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(raw);
  if (bracketed) {
    return {
      server: bracketed[1],
      port: bracketed[2] ? parseInt(bracketed[2], 10) : null,
      tls: currentTls,
    };
  }
  if ((raw.match(/:/g) || []).length === 1) {
    const [host, portText] = raw.split(':');
    return { server: host, port: portText ? parseInt(portText, 10) : null, tls: currentTls };
  }
  return { server: raw, port: null, tls: currentTls };
}

function parseArgs(argv = process.argv.slice(2)) {
  if (argv.includes('--help') || argv.includes('-h')) return { help: true };
  const saved = loadConfig();
  let server = saved.server || '127.0.0.1';
  let port = saved.port || 3000;
  let tls = !!saved.tls;
  const forceTls = argv.includes('--tls');

  const serverIdx = argv.indexOf('--server');
  if (serverIdx !== -1 && serverIdx + 1 < argv.length) {
    const parsed = parseServerAddress(argv[serverIdx + 1], tls);
    if (parsed) {
      server = parsed.server;
      if (parsed.port) port = parsed.port;
      tls = parsed.tls;
    }
  }
  const portIdx = argv.indexOf('--port');
  if (portIdx !== -1 && portIdx + 1 < argv.length) {
    port = parseInt(argv[portIdx + 1], 10) || port;
  }
  if (forceTls) tls = true;
  return { server, port, tls };
}

// 剥离控制字符，防止用户名/消息中的 ANSI/C1 序列注入终端
/* eslint-disable no-control-regex */
function stripControls(text) {
  return String(text ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f\u0080-\u009f]/g, '');
}

class PortableChat {
  constructor(server, port, tls = false) {
    this.server = server;
    this.port = port;
    this.tls = !!tls;
    this.client = new Client(server, port, tls);
    this.user = null;
    this.friends = [];
    this.onlineUsers = new Set();
    this.currentFriendId = null;
    this._disconnectedAt = 0;

    this.rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    this.rl.on('line', (line) => this._onLine(line));
    this.rl.on('SIGINT', () => this._quit());
    this._setupWsHandlers();
  }

  ask(question) {
    return new Promise((resolve) => this.rl.question(question, resolve));
  }

  _print(line) {
    process.stdout.write('\r\x1b[2K');
    console.log(stripControls(line));
    if (this.user) this._prompt();
  }

  _printLines(lines) {
    process.stdout.write('\r\x1b[2K');
    console.log(lines.map(stripControls).join('\n'));
    if (this.user) this._prompt();
  }

  _prompt() {
    const who = this.currentFriendId
      ? `#${this.currentFriendId}> `
      : this.user
        ? `${stripControls(this.user.username)}#${this.user.id}> `
        : '> ';
    this.rl.setPrompt(who);
    this.rl.prompt();
  }

  async run() {
    this._printLines([
      '========================================',
      '  LocalChat 命令行便携版',
      '  仅好友对话与添加好友',
      '========================================',
      `服务器: ${this.client.baseUrl}`,
      '',
    ]);

    const check = await this.client.getUsersByIp();
    if (!Array.isArray(check)) {
      console.log('');
      console.log(`✗ 无法连接服务器 ${this.client.baseUrl}`);
      console.log('  请先启动 LocalChat 服务器，再运行本程序：');
      console.log('  1. 在 LocalChat 项目目录执行:  npm install');
      console.log('  2. 启动服务器:  npm start');
      console.log('  3. 重新运行:  npm run portable');
      console.log('  如果是连接其他电脑的服务器，请用:  npm run portable -- --server <IP>:<端口>');
      process.exit(1);
    }

    saveConfig({ server: this.server, port: this.port, tls: this.tls });
    this.client.connect();
    await this._loginFlow();
    this._printHelp();
    this._prompt();
  }

  // ---------- 登录 ----------
  async _loginFlow() {
    for (;;) {
      const lines = ['1. 创建新账号', '2. 用ID登录'];
      let ipUsers = [];
      const res = await this.client.getUsersByIp();
      if (Array.isArray(res)) ipUsers = res;
      if (ipUsers.length > 0) {
        lines.push('3. 本机已有账号:');
        for (const u of ipUsers) {
          const label = u.is_ai ? u.display_id || `openclaw-${u.ip}-?` : `${u.ip}-${u.ip_index || '?'}`;
          lines.push(`     #${u.id} ${u.username} (${label})`);
        }
      }
      lines.push('0. 退出');
      this._printLines(lines);

      const choice = (await this.ask('请选择: ')).trim();
      if (choice === '0' || choice.toLowerCase() === 'q') return this._quit();

      if (choice === '1') {
        const name = (await this.ask('输入昵称: ')).trim();
        if (!name) {
          this._print('昵称不能为空');
          continue;
        }
        const result = await this.client.register(name);
        if (result.error) {
          this._print('注册失败: ' + result.error);
          continue;
        }
        this._print(`注册成功！你的账号是 ${result.user.ip}-${result.user.ip_index || '?'} (#${result.user.id})，请牢记此ID用于登录`);
        return this._enterApp(result.user);
      }

      if (choice === '2') {
        const id = parseInt((await this.ask('输入ID: ')).trim(), 10);
        if (!id) {
          this._print('无效ID');
          continue;
        }
        const result = await this.client.login(id);
        if (result.error) {
          this._print('登录失败: ' + result.error);
          continue;
        }
        return this._enterApp(result.user);
      }

      if (choice === '3' && ipUsers.length > 0) {
        const idx = parseInt((await this.ask('选择账号编号: ')).trim(), 10);
        if (!idx || idx < 1 || idx > ipUsers.length) {
          this._print('无效选择');
          continue;
        }
        const result = await this.client.login(ipUsers[idx - 1].id);
        if (result.error) {
          this._print('登录失败: ' + result.error);
          continue;
        }
        return this._enterApp(result.user);
      }

      this._print('无效选择');
    }
  }

  _enterApp(user) {
    this.user = user;
    this.client.user = user;
    this.client.wsAuth();
    this._print(`已登录: ${user.username} (#${user.id})`);
  }

  // ---------- 命令 ----------
  _printHelp() {
    this._printLines([
      '── 可用命令 ──────────────────────────────',
      '  /list          好友列表 (含在线状态)',
      '  /add <ID>      添加好友',
      '  /requests      查看好友请求',
      '  /accept <ID>   接受好友请求',
      '  /msg <ID>      打开与好友的对话',
      '  /back          退出当前对话',
      '  /quit          退出程序',
      '──────────────────────────────────────────',
      '进入对话后直接输入内容即可发送消息',
    ]);
  }

  async _showFriends() {
    const res = await this.client.getFriends(this.user.id);
    this.friends = Array.isArray(res) ? res : [];
    if (this.friends.length === 0) {
      this._print('暂无好友，输入 /add <用户ID> 添加好友');
      return;
    }
    const lines = [`--- 好友列表 (${this.friends.length}) ---`];
    for (const f of this.friends) {
      const online = this.onlineUsers.has(Number(f.id)) ? '●在线' : '○离线';
      lines.push(`  #${f.id} ${f.username} (${f.ip}) ${online}    输入 /msg ${f.id} 聊天`);
    }
    this._printLines(lines);
  }

  async _addFriend(friendId) {
    if (Number(friendId) === Number(this.user.id)) return this._print('不能添加自己为好友');
    const res = await this.client.addFriend(this.user.id, friendId);
    if (res.error) this._print('添加失败: ' + res.error);
    else this._print('好友请求已发送给 #' + friendId);
  }

  async _showRequests() {
    const res = await this.client.getPendingRequests(this.user.id);
    const requests = Array.isArray(res) ? res : [];
    if (requests.length === 0) return this._print('暂无好友请求');
    const lines = [`--- 好友请求 (${requests.length}) ---`];
    for (const r of requests) {
      lines.push(`  #${r.id} ${r.username} (${r.ip})    输入 /accept ${r.id} 接受`);
    }
    this._printLines(lines);
  }

  async _acceptFriend(friendId) {
    const res = await this.client.acceptFriend(this.user.id, friendId);
    if (res.error) return this._print('操作失败: ' + res.error);
    this._print('已接受 #' + friendId + ' 的好友请求');
    const friends = await this.client.getFriends(this.user.id);
    if (Array.isArray(friends)) this.friends = friends;
  }

  async _openChat(friendId) {
    this.currentFriendId = friendId;
    this._print(`--- 与 #${friendId} 的对话 (直接输入内容发送, /back 返回) ---`);
    const res = await this.client.getPrivateHistory(this.user.id, friendId, 50, this.user.id);
    const messages = Array.isArray(res) ? res : [];
    if (messages.length === 0) return this._print('(暂无历史消息)');
    for (const m of messages) {
      const who = Number(m.sender_id) === Number(this.user.id) ? '你' : m.sender_name || '#' + m.sender_id;
      const time = this._fmtTime(m.created_at);
      const text = m.status === 'recalled' ? '[消息已撤回]' : m.content;
      this._print(`[${time}] ${who}: ${text}`);
    }
  }

  async _handleCommand(cmd) {
    const parts = cmd.slice(1).split(/\s+/);
    const name = parts[0].toLowerCase();
    switch (name) {
      case 'help':
        return this._printHelp();
      case 'list':
        return this._showFriends();
      case 'add':
        if (!parts[1] || !parseInt(parts[1], 10)) return this._print('用法: /add <用户ID>');
        return this._addFriend(parseInt(parts[1], 10));
      case 'requests':
        return this._showRequests();
      case 'accept':
        if (!parts[1] || !parseInt(parts[1], 10)) return this._print('用法: /accept <用户ID>');
        return this._acceptFriend(parseInt(parts[1], 10));
      case 'msg':
        if (!parts[1] || !parseInt(parts[1], 10)) return this._print('用法: /msg <好友ID>');
        return this._openChat(parseInt(parts[1], 10));
      case 'back':
        this.currentFriendId = null;
        return this._print('已退出对话');
      case 'quit':
      case 'exit':
        return this._quit();
      default:
        this._print('未知命令: ' + cmd + ' (输入 /help 查看帮助)');
    }
  }

  _onLine(line) {
    const text = line.trim();
    if (!text) return this._prompt();

    if (text.startsWith('/')) {
      this._handleCommand(text).catch((err) => this._print('命令执行失败: ' + (err.message || err)));
      return;
    }

    if (!this.currentFriendId) {
      return this._print('未选择对话。输入 /msg <好友ID> 开始聊天，或 /help 查看帮助');
    }
    const ok = this.client.sendPrivateMsg(this.currentFriendId, text);
    if (!ok) this._print('发送失败：连接已断开，正在自动重连...');
    else this._prompt();
  }

  // ---------- WebSocket 事件 ----------
  _setupWsHandlers() {
    this.client.on('ws_open', () => {
      if (!this.user) return;
      this._print('● 连接已建立');
      if (this.currentFriendId) this._reloadCurrentChat();
    });

    this.client.on('ws_close', () => {
      if (!this.user) return;
      this._disconnectedAt = Date.now();
      this._print('○ 连接断开，3秒后自动重连...');
    });

    this.client.on('new_private_msg', (data) => {
      if (!this.user) return;
      const msg = data.message;
      const time = this._fmtTime(msg.created_at);
      const fromMe = Number(msg.sender_id) === Number(this.user.id);
      const who = fromMe ? '你' : msg.sender_name || '#' + msg.sender_id;
      if (fromMe && Number(msg.receiver_id) === Number(this.currentFriendId)) {
        this._print(`[${time}] ${who}: ${msg.content}`);
      } else if (!fromMe && Number(msg.sender_id) === Number(this.currentFriendId)) {
        this._print(`[${time}] ${who}: ${msg.content}`);
      } else if (!fromMe) {
        this._print(`[新私聊] ${who}: ${msg.content}    输入 /msg ${msg.sender_id} 回复`);
      }
    });

    this.client.on('msg_recalled', (data) => {
      if (!this.user) return;
      const msg = (data && data.message) || {};
      this._print(`[消息已撤回] #${msg.id || '?'}`);
    });

    this.client.on('friend_online', (data) => {
      if (!this.user) return;
      this.onlineUsers.add(Number(data.userId));
      if (Number(data.userId) !== Number(this.user.id)) this._print(`[在线] #${data.userId} 上线了`);
    });

    this.client.on('friend_offline', (data) => {
      if (!this.user) return;
      this.onlineUsers.delete(Number(data.userId));
      this._print(`[离线] #${data.userId} 下线了`);
    });

    this.client.on('online_users', (data) => {
      if (!this.user) return;
      this.onlineUsers = new Set((data.userIds || []).map(Number));
    });

    this.client.on('friend_request', (data) => {
      if (!this.user) return;
      const from = data.from || {};
      this._print(`[好友请求] ${from.username || ''} (#${from.id}) 请求添加你为好友，输入 /requests 查看`);
    });

    this.client.on('request_handled', (data) => {
      if (!this.user) return;
      if (data && data.status === 'accepted') this._print('[通知] 你的好友请求已被接受');
    });

    this.client.on('new_friend', (data) => {
      if (!this.user) return;
      const user = data.user || {};
      this._print(`[新好友] ${user.username || ''} (#${user.id}) 已成为你的好友，输入 /msg ${user.id} 聊天`);
    });

    this.client.on('friend_removed', (data) => {
      if (!this.user) return;
      const by = (data && data.by) || {};
      this._print(`⚠ ${by.username || '#' + by.id || '对方'} 删除了好友关系`);
      if (this.currentFriendId && Number(this.currentFriendId) === Number(by.id)) {
        this.currentFriendId = null;
        this._print('已退出当前对话');
      }
      this._prompt();
    });

    this.client.on('kicked', () => {
      if (!this.user) return;
      this._print('⚠ 该账号已在其他设备登录，本连接已被关闭（请退出后重新登录）');
    });

    this.client.on('error', (data) => {
      if (!this.user) return;
      this._print('⚠ ' + ((data && data.message) || '服务器返回错误'));
    });
  }

  async _reloadCurrentChat() {
    const res = await this.client.getPrivateHistory(this.user.id, this.currentFriendId, 50, this.user.id);
    const messages = Array.isArray(res) ? res : [];
    const since = this._disconnectedAt || 0;
    for (const m of messages) {
      let created;
      try {
        created = new Date(m.created_at + 'Z').getTime();
      } catch {
        continue;
      }
      if (!(created > since)) continue;
      const who = Number(m.sender_id) === Number(this.user.id) ? '你' : m.sender_name || '#' + m.sender_id;
      const time = this._fmtTime(m.created_at);
      const text = m.status === 'recalled' ? '[消息已撤回]' : m.content;
      this._print(`[${time}] ${who}: ${text}`);
    }
  }

  _fmtTime(createdAt) {
    if (!createdAt) return '';
    const d = new Date(createdAt + 'Z');
    if (Number.isNaN(d.getTime())) return '';
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  _quit() {
    try {
      this.client.disconnect();
    } catch {}
    console.log('再见！');
    process.exit(0);
  }
}

function main() {
  const cfg = parseArgs();
  if (cfg.help) return showHelp();
  const app = new PortableChat(cfg.server, cfg.port, cfg.tls);
  app.run().catch((err) => {
    console.error('启动失败:', err.message);
    process.exit(1);
  });
}

if (require.main === module) main();

module.exports = { PortableChat, parseArgs, parseServerAddress, loadConfig, saveConfig, stripControls };
