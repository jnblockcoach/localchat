// Express 应用装配（独立于启动，便于测试）
const express = require('express');
const path = require('path');
const config = require('./config');
const logger = require('./logger');
const { rateLimit } = require('./rate-limit');
const { errorMiddleware } = require('./errors');
const { requireSameOrigin } = require('./origin');

const users = require('./routes/users');
const friends = require('./routes/friends');
const groups = require('./routes/groups');
const messages = require('./routes/messages');
const files = require('./routes/files');
const blocks = require('./routes/blocks');
const ai = require('./routes/ai');
const cli = require('./routes/cli');

function createApp({ secure = false } = {}) {
  const app = express();
  app.set('etag', false);
  app.disable('x-powered-by');

  // 基础安全响应头（前端使用内联样式/事件，故保留 unsafe-inline）
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; media-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self' ws: wss:; frame-ancestors 'none'"
    );
    next();
  });

  // 全局限流（按 IP 聚合）
  app.use('/api', rateLimit(config.RATE.global));
  // 拒绝浏览器的跨站写请求（无 Origin 的 CLI/插件保持兼容）
  app.use('/api', requireSameOrigin);
  app.use(express.json());
  app.use(logger.request);

  // API 禁用缓存
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // 无需鉴权的轻量健康检查：供局域网扫描与测试就绪探测使用，避免公开用户目录。
  app.get('/api/health', (req, res) => res.json({ ok: true }));

  app.use(express.static(path.join(__dirname, '..', 'public')));
  app.use('/api/users', users);
  app.use('/api/friends', friends);
  app.use('/api/groups', groups);
  app.use('/api/messages', messages);
  app.use('/api/files', files);
  app.use('/api/block', blocks);
  app.use('/api/ai', ai);
  app.use('/cli', cli);

  // API 统一 404，保证错误响应也是 { error, code }。
  app.use('/api', (req, res) => {
    res.status(404).json({ error: '接口不存在', code: 'NOT_FOUND' });
  });

  // 统一错误边界：必须在所有路由之后
  app.use(errorMiddleware(logger));
  return app;
}

module.exports = { createApp };
