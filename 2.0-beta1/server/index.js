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

installProcessGuards(logger);

logger.info('初始化数据库...');
initDatabase();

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

const secure = Boolean(config.TLS.cert && config.TLS.key);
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
setupWebSocket(server);

server.listen(config.PORT, '0.0.0.0', () => {
  logger.info('========================================');
  logger.info('  LocalChat 2.0-alpha1 已启动');
  logger.info('========================================');
  logger.info(`  本机访问: ${secure ? 'https' : 'http'}://127.0.0.1:${config.PORT}`);
  for (const name of Object.keys(os.networkInterfaces())) {
    for (const net of os.networkInterfaces()[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        logger.info(`  局域网访问: ${secure ? 'https' : 'http'}://${net.address}:${config.PORT}`);
      }
    }
  }
  logger.info('========================================');
});
