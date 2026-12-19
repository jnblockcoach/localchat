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

// 解析 --server / 修改服务器输入：支持 host、host:port、[IPv6]:port、https://...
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
  // 裸 IPv6 字面量（含多个冒号）或普通主机名
  return { server: raw, port: null, tls: currentTls };
}

module.exports = { load, save, parseServerAddress };
