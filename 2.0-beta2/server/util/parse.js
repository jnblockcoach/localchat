// 严格正整数 ID（用于登录、上传表单交叉校验等非 schema 场景）
function parseId(value) {
  const s = String(value ?? '').trim();
  if (!/^\d{1,15}$/.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

module.exports = { parseId };
