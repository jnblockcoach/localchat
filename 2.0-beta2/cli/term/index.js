// TerminalUI 组合入口：构造函数 + 各模块方法 mixin（行为与原 term.js 一致）
const base = require('./base');
const login = require('./login');
const main = require('./main');
const views = require('./views');
const commands = require('./commands');
const ws = require('./ws');

class TerminalUI {
constructor(client) {
    this.client = client;
    this.currentUser = null;
    this.currentChatType = null;
    this.currentChatId = null;
    this.currentTab = 'friends';
    this.friends = [];
    this.groups = [];
    this.onlineUsers = new Set();
    this.chatMessages = [];
    this.inputBuffer = '';
    this._inMainScreen = false;
    this._loginCtrlCListener = null;
    this.contactIndex = 0;
    this.msgScroll = 0;
    this.pendingRequests = 0;
    this._reqList = [];
    this._reqIndex = 0;
    this._uiMode = 'select';       // select=选择栏导航, input=命令/消息输入, requests=好友请求视图, ai=AI助理视图
    this._selectStage = 'tab';     // tab=标签选择, list=列表选择
    this._aiStatus = null;
    this._aiPeersPending = [];
    this._aiPeers = [];
    this._gcFriends = [];
    this._gcIndex = 0;
    this._gcSelected = new Set();
    this._wsFiles = [];
    this._wsIndex = 0;
    this._wsView = false;   // false=AI主视图, true=workspace列表, 'content'=workspace内容
    this._initCommands();
    this._setupWsHandlers();
  }
}

Object.assign(
  TerminalUI.prototype,
  base,
  login,
  main,
  views,
  commands,
  ws
);

module.exports = TerminalUI;
