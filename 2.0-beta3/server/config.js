// 全局配置：常量与环境变量集中于此，避免魔法数字散落
const path = require('path');

const MB = 1024 * 1024;
const intEnv = (name, def, min = 1) => {
  const n = parseInt(process.env[name], 10);
  return Number.isFinite(n) && n >= min ? n : def;
};
const bytesEnv = () => {
  const bytes = parseInt(process.env.LOCALCHAT_LOG_MAX_BYTES, 10);
  if (Number.isFinite(bytes) && bytes > 0) return bytes;
  return intEnv('LOCALCHAT_LOG_MAX_MB', 5) * MB;
};

const DATA_DIR = process.env.LOCALCHAT_DATA_DIR || path.join(__dirname, '..', 'data');

module.exports = {
  PORT: intEnv('PORT', 3000),
  HOST: process.env.LOCALCHAT_HOST || null,
  DATA_DIR,
  DB_PATH: path.join(DATA_DIR, 'chat.db'),
  FILES_DIR: path.join(DATA_DIR, 'files'),
  LOG_DIR: path.join(DATA_DIR, 'logs'),

  LIMITS: {
    message: 4000,
    history: 200,
    historyOffset: 1000000,
    username: 20,
    loginId: 40,
    groupName: 30,
    announcement: 500,
    members: 200,
    uploadBytes: 100 * MB,
    workspaceBytes: 200 * 1024,
    searchResults: 20,
  },

  QUOTA: {
    userMB: intEnv('LOCALCHAT_USER_QUOTA_MB', 500),
    totalMB: intEnv('LOCALCHAT_TOTAL_QUOTA_MB', 5120),
  },

  RATE: {
    global: { windowMs: 60000, max: 300, keyBy: 'ip' },
    register: { windowMs: 60000, max: 30 },
    login: { windowMs: 60000, max: 20 },
    upload: { windowMs: 60000, max: 20 },
    friendAdd: { windowMs: 60000, max: 30 },
    aiRegister: { windowMs: 60000, max: 5 },
  },

  WS: {
    authTimeoutMs: 30000,
    heartbeatMs: 30000,
    maxPayload: 1024 * 1024,
    rateWindowMs: 10000,
    rateMax: 30,
  },

  LOG: {
    maxBytes: bytesEnv(),
    retentionMs: 7 * 86400000,
    requests: process.env.LOCALCHAT_LOG_REQUESTS !== '0',
  },

  CLEANUP: {
    maxAgeMs: 7 * 86400000,
    intervalMs: 86400000,
  },

  UPLOAD_EXTS: ['.md', '.txt', '.jpg', '.jpeg', '.png', '.bmp', '.wav', '.mp3', '.mp4'],
  PREVIEW_IMAGE_EXTS: ['.jpg', '.jpeg', '.png', '.bmp'],
  PREVIEW_TEXT_EXTS: ['.md', '.txt'],
  PREVIEW_MEDIA_EXTS: ['.mp4', '.mp3', '.wav'],
  WORKSPACE_TEXT_EXTS: ['.md', '.txt', '.json', '.json5', '.yml', '.yaml', '.toml', '.sh', '.js', '.py'],

  OPENCLAW_PORT: 18789,

  // 可选 TLS：同时提供证书与私钥文件路径才启用 HTTPS/WSS
  TLS: {
    cert: process.env.LOCALCHAT_TLS_CERT || null,
    key: process.env.LOCALCHAT_TLS_KEY || null,
  },
};
