// 启动入口：数据库 → 清理 → HTTP/WS → 监听
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const config = require('./config');
const logger = require('./logger');
const { initDatabase } = require('./db');
const { cleanupOrphanFiles } = require('./cleanup');
const { setupWebSocket } = require('./ws');
const { createApp } = require('./app');
const { installProcessGuards } = require('./errors');
const pkg = require('../package.json');

installProcessGuards(logger);

logger.info(`初始化数据库... (LocalChat ${pkg.version})`);
try {
  initDatabase();
} catch (err) {
  logger.error(`数据库初始化失败: ${err.message}`);
  process.exit(1);
}

try {
  cleanupOrphanFiles();
} catch (err) {
  logger.warn(`孤儿文件清理失败: ${err.message}`);
}
setInterval(() => {
  try {
    cleanupOrphanFiles();
  } catch (err) {
    logger.warn(`孤儿文件清理失败: ${err.message}`);
  }
}, config.CLEANUP.intervalMs).unref();

const hasCert = Boolean(config.TLS.cert);
const hasKey = Boolean(config.TLS.key);
if (hasCert !== hasKey) {
  logger.error('TLS 配置不完整：LOCALCHAT_TLS_CERT 与 LOCALCHAT_TLS_KEY 必须同时提供');
  process.exit(1);
}
const secure = hasCert && hasKey;
const app = createApp({ secure });
let server;
if (secure) {
  let tlsOptions;
  try {
    tlsOptions = {
      cert: fs.readFileSync(config.TLS.cert),
      key: fs.readFileSync(config.TLS.key),
    };
  } catch (err) {
    logger.error(`TLS 证书加载失败: ${err.message}`);
    process.exit(1);
  }
  server = https.createServer(tlsOptions, app);
  logger.info('TLS 已启用（HTTPS/WSS）');
} else {
  server = http.createServer(app);
}

try {
  setupWebSocket(server);
} catch (err) {
  logger.error(`WebSocket 初始化失败: ${err.message}`);
  process.exit(1);
}

// 端口占用、权限不足等监听错误必须让进程失败退出，而不是被进程级兜底吞掉。
server.on('error', (err) => {
  logger.error(`服务器监听失败: ${err.message}`);
  process.exit(1);
});

const hostForUrl = (address) => (String(address).includes(':') ? `[${address}]` : address);
const listenCallback = () => {
  logger.info('========================================');
  logger.info(`  LocalChat ${pkg.version} 已启动`);
  logger.info('========================================');
  logger.info(`  监听地址: ${config.HOST || '所有接口'}:${config.PORT}`);
  logger.info(`  本机访问: ${secure ? 'https' : 'http'}://127.0.0.1:${config.PORT}`);
  if (!config.HOST) {
    logger.info(`  本机 IPv6: ${secure ? 'https' : 'http'}://[::1]:${config.PORT}`);
  }
  for (const name of Object.keys(os.networkInterfaces())) {
    for (const net of os.networkInterfaces()[name] || []) {
      if ((net.family === 'IPv4' || net.family === 'IPv6') && !net.internal) {
        logger.info(`  局域网访问: ${secure ? 'https' : 'http'}://${hostForUrl(net.address)}:${config.PORT}`);
      }
    }
  }
  logger.info('========================================');
};

try {
  if (config.HOST) server.listen(config.PORT, config.HOST, listenCallback);
  else server.listen(config.PORT, listenCallback);
} catch (err) {
  logger.error(`服务器监听失败: ${err.message}`);
  process.exit(1);
}
