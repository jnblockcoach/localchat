// 字符清洗：控制字符（终端注入/日志污染）与不可见字符（显示欺骗）
/* eslint-disable no-control-regex -- 本文件职责就是识别并剥离控制/不可见字符 */

// 保留 \t \n（多行文本）
function stripControl(text) {
  return String(text ?? '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u0080-\u009f]/g, '')
    .replace(/[\u00ad\u061c\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g, '');
}

// 单行字段：去掉所有控制字符
function stripControlSingleLine(text) {
  return String(text ?? '')
    .replace(/[\u0000-\u001f\u007f\u0080-\u009f]/g, '')
    .replace(/[\u00ad\u061c\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g, '')
    .trim();
}

module.exports = { stripControl, stripControlSingleLine };
