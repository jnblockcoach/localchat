// 日志：控制台 + 文件（按大小轮转、按天保留、可关闭逐请求日志）
const fs = require('fs');
const path = require('path');
const config = require('./config');

fs.mkdirSync(config.LOG_DIR, { recursive: true });

// 清理过期日志（启动时）
try {
  const now = Date.now();
  for (const name of fs.readdirSync(config.LOG_DIR)) {
    const file = path.join(config.LOG_DIR, name);
    const stat = fs.statSync(file);
    if (stat.isFile() && now - stat.mtimeMs > config.LOG.retentionMs) fs.unlinkSync(file);
  }
} catch {}

const baseName = path.join(config.LOG_DIR, `server-${new Date().toISOString().slice(0, 10)}`);
const currentFile = `${baseName}.log`;
let written = 0;
try {
  written = fs.statSync(currentFile).size;
} catch {
  written = 0;
}
let rotateSeq = 0;

function writeLine(line) {
  try {
    const bytes = Buffer.byteLength(line, 'utf8') + 1;
    if (written + bytes > config.LOG.maxBytes) {
      const rotated = `${baseName}-${++rotateSeq}-${Date.now()}.log`;
      try {
        fs.renameSync(currentFile, rotated);
      } catch {}
      written = 0;
    }
    fs.appendFileSync(currentFile, line + '\n');
    written += bytes;
  } catch (err) {
    console.error(`[logger] 写日志失败: ${err.message}`);
  }
}

function stamp() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}

const logger = {
  info(msg, ...args) {
    const line = `[${stamp()}] [INFO] ${msg}${args.length ? ' ' + args.join(' ') : ''}`;
    console.log(line);
    writeLine(line);
  },
  warn(msg, ...args) {
    const line = `[${stamp()}] [WARN] ${msg}${args.length ? ' ' + args.join(' ') : ''}`;
    console.warn(line);
    writeLine(line);
  },
  error(msg, ...args) {
    const line = `[${stamp()}] [ERROR] ${msg}${args.length ? ' ' + args.join(' ') : ''}`;
    console.error(line);
    writeLine(line);
  },
  request(req, res, next) {
    if (!config.LOG.requests) return next();
    const start = Date.now();
    res.on('finish', () => logger.info(`${req.method} ${req.originalUrl} ${res.statusCode} ${Date.now() - start}ms`));
    next();
  },
};

module.exports = logger;
