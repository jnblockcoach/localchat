const termkit = require('terminal-kit');
const term = termkit.terminal;
const { stripTerminalControls } = require('../../shared/terminal');

module.exports = {
_menu(items, options = {}) {
    return new Promise((resolve) => {
      term.singleColumnMenu(items, Object.assign({ cancelable: true }, options), (err, resp) => {
        if (err || !resp || resp.canceled || resp.selectedIndex < 0) { resolve(-1); return; }
        resolve(resp.selectedIndex);
      });
    });
  },

_input(options = {}) {
    return new Promise((resolve) => {
      term.grabInput(true);
      options = Object.assign({ cancelable: true }, options);
      term.inputField(options, (err, value) => {
        resolve((err || value === undefined) ? null : value);
      });
    });
  },

_drawFull() {
    term.bgDefaultColor();
    term.clear();
  },

_screenW() {
    const w = term.width;
    return Number.isFinite(w) ? w : 80;
  },

_screenH() {
    const h = term.height;
    return Number.isFinite(h) ? h : 24;
  },

_sidebarW() { return Math.max(16, Math.floor(this._screenW() * 0.28)); },

_put(x, y, text, color) {
    if (y < 0 || y >= this._screenH()) return;
    // R7：剥离控制字符（ANSI/C1/回车等）防终端注入；换行符会破坏全屏布局，统一替换为空格
    text = stripTerminalControls(text, { singleLine: true }).slice(0, this._screenW() - x);
    term.moveTo(x, y);
    if (color) {
      if (typeof color === 'object') {
        term.colorRgb(color.r, color.g, color.b, text);
      } else {
        // 支持链式样式如 'brightWhite.bgCyan'
        const chain = String(color).split('.');
        let fn = term;
        for (const p of chain) fn = fn[p];
        if (typeof fn === 'function') fn(text);
        else term(text);
      }
    } else {
      term(text);
    }
  },

_eraseLine(y) {
    term.moveTo(0, y);
    term.eraseLine();
    term(' '.repeat(this._screenW()));
  },

_centeredBox(w, h) {
    const x = Math.max(0, Math.floor((this._screenW() - w) / 2));
    const y = Math.max(0, Math.floor((this._screenH() - h) / 2));
    this._box(x, y, w, h);
    return { x, y, w, h };
  },

_box(x, y, w, h) {
    const top = '\u250C' + '\u2500'.repeat(w - 2) + '\u2510';
    const mid = '\u2502';
    const bot = '\u2514' + '\u2500'.repeat(w - 2) + '\u2518';
    this._put(x, y, top, 'brightCyan');
    for (let i = 1; i < h - 1; i++) {
      this._put(x, y + i, mid, 'brightCyan');
      this._put(x + w - 1, y + i, mid, 'brightCyan');
    }
    this._put(x, y + h - 1, bot, 'brightCyan');
  },

_enableCtrlCExit() {
    if (this._loginCtrlCListener) return;
    this._loginCtrlCListener = (name) => {
      if (name === 'CTRL_C') this._exit();
    };
    term.on('key', this._loginCtrlCListener);
  },

_disableCtrlCExit() {
    if (this._loginCtrlCListener) {
      term.removeListener('key', this._loginCtrlCListener);
      this._loginCtrlCListener = null;
    }
  },

_displayWidth(str) {
    let w = 0;
    for (const ch of str) {
      const cp = ch.codePointAt(0);
      if ((cp >= 0x1100 && cp <= 0x115F) ||
          (cp >= 0x2329 && cp <= 0x232A) ||
          (cp >= 0x2E80 && cp <= 0xA4CF) ||
          (cp >= 0xA960 && cp <= 0xA97C) ||
          (cp >= 0xAC00 && cp <= 0xD7A3) ||
          (cp >= 0xF900 && cp <= 0xFAFF) ||
          (cp >= 0xFE10 && cp <= 0xFE19) ||
          (cp >= 0xFE30 && cp <= 0xFE6F) ||
          (cp >= 0xFF01 && cp <= 0xFF60) ||
          (cp >= 0xFFE0 && cp <= 0xFFE6) ||
          (cp >= 0x1F300 && cp <= 0x1F64F) ||
          (cp >= 0x1F900 && cp <= 0x1F9FF) ||
          (cp >= 0x20000 && cp <= 0x2FFFD) ||
          (cp >= 0x30000 && cp <= 0x3FFFD)) {
        w += 2;
      } else {
        w += 1;
      }
    }
    return w;
  },

_setCursorToInput() {
    const x = 3 + this._displayWidth(this.inputBuffer);
    const y = this._screenH() - 1;
    term.moveTo(x, y);
  },

_fmtTime(createdAt) {
    if (!createdAt) return '';
    const d = new Date(createdAt + 'Z');
    if (isNaN(d.getTime())) return '';
    return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  },

_sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  },

_waitKey() {
    return new Promise((resolve) => {
      term.grabInput(true);
      term.once('key', () => {
        resolve();
      });
    });
  },

_exit() {
    this._disableCtrlCExit();
    try { if (this.client) this.client.disconnect(); } catch {}
    term.grabInput(false);
    term.fullscreen(false);
    term.styleReset();
    term.moveTo(0, term.height - 1);
    console.log('');
    process.exit(0);
  },

_clientPort() {
    const m = (this.client.baseUrl || '').match(/:(\d+)$/);
    return m ? parseInt(m[1]) : 3000;
  }
};
