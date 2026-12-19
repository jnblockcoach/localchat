// 终端输出清洗：剥离 C0/C1 控制字符；可选把换行替换为空格。
/* eslint-disable no-control-regex */
const CONTROL_RE = /[\u0000-\u0008\u000b-\u001f\u007f\u0080-\u009f]/g;

function stripTerminalControls(text, { singleLine = false } = {}) {
  const value = String(text ?? '').replace(CONTROL_RE, '');
  return singleLine ? value.replace(/\n/g, ' ') : value;
}

module.exports = { stripTerminalControls };
