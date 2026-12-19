const fs = require('fs');
const path = require('path');
const os = require('os');

// 支持环境变量覆盖配置文件（测试/多实例）
const CONFIG_PATH =
  process.env.LOCALCHAT_CLI_CONFIG || path.join(os.homedir(), '.localchat', 'config.json');
const CONFIG_DIR = path.dirname(CONFIG_PATH);

function ensureDir() {
  if (!fs.existsSync(CONFIG_DIR)) {
    fs.mkdirSync(CONFIG_DIR, { recursive: true });
  }
}

function load() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const data = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
      return { server: '127.0.0.1', port: 3000, tls: false, ...data };
    }
  } catch {}
  return { server: '127.0.0.1', port: 3000, tls: false };
}

function save(data) {
  ensureDir();
  try {
    const merged = { ...load(), ...data };
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(merged, null, 2), 'utf8');
  } catch (err) {
    console.error('保存配置失败:', err.message);
  }
}

module.exports = { load, save };
