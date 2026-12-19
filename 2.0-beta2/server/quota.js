// 上传配额：单用户 + 全站
const { getDb } = require('./db');
const config = require('./config');

const MB = 1024 * 1024;

function checkUploadQuota(userId, addBytes) {
  const db = getDb();
  const add = Number(addBytes) || 0;

  const userSum = db
    .prepare('SELECT COALESCE(SUM(size), 0) AS s FROM files WHERE uploader_id = ?')
    .get(userId).s;
  if (userSum + add > config.QUOTA.userMB * MB) {
    return { ok: false, error: `个人存储空间不足（上限 ${config.QUOTA.userMB}MB）` };
  }

  const total = db.prepare('SELECT COALESCE(SUM(size), 0) AS s FROM files').get().s;
  if (total + add > config.QUOTA.totalMB * MB) {
    return { ok: false, error: '服务器存储空间不足，请联系管理员清理' };
  }

  return { ok: true };
}

module.exports = { checkUploadQuota };
