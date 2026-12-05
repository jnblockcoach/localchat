// 统一错误类型与错误边界
class AppError extends Error {
  constructor(status, message, code = 'ERROR') {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

const badRequest = (message) => new AppError(400, message, 'BAD_REQUEST');
const unauthorized = (message) => new AppError(401, message, 'UNAUTHORIZED');
const forbidden = (message) => new AppError(403, message, 'FORBIDDEN');
const notFound = (message) => new AppError(404, message, 'NOT_FOUND');
const tooLarge = (message) => new AppError(413, message, 'TOO_LARGE');
const tooMany = (message) => new AppError(429, message, 'TOO_MANY_REQUESTS');

// 包装 async 路由，异常统一交给错误中间件
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Express 统一错误中间件：4xx 返回业务文案，5xx 仅返回通用文案（细节进日志）
function errorMiddleware(logger) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    if (res.headersSent) return next(err);

    let status = 500;
    let message = '服务器内部错误';
    let code = 'INTERNAL';

    if (err instanceof AppError) {
      status = err.status;
      message = err.message;
      code = err.code;
    } else if (err && err.type === 'entity.parse.failed') {
      status = 400;
      message = '请求格式错误';
      code = 'BAD_JSON';
    } else if (err && err.type === 'entity.too.large') {
      status = 413;
      message = '请求体过大';
      code = 'TOO_LARGE';
    } else if (err && err.name === 'MulterError') {
      status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      message = err.code === 'LIMIT_FILE_SIZE' ? '文件过大（上限 100MB）' : '文件上传失败';
      code = 'UPLOAD';
    } else if (err && err.status >= 400 && err.status < 500) {
      status = err.status;
      message = '请求错误';
      code = 'BAD_REQUEST';
    }

    if (status >= 500) {
      logger.error(`HTTP 未处理异常: ${req.method} ${req.originalUrl} ${err && err.stack ? err.stack : err}`);
    }
    res.status(status).json({ error: message, code });
  };
}

// 进程级最后兜底：记录但尽量保持服务可用（已知未捕获路径均已在边界内处理）
function installProcessGuards(logger) {
  process.on('unhandledRejection', (reason) => {
    logger.error(`未处理的 Promise 拒绝: ${reason && reason.stack ? reason.stack : reason}`);
  });
  process.on('uncaughtException', (err) => {
    logger.error(`未捕获异常: ${err && err.stack ? err.stack : err}`);
  });
}

module.exports = {
  AppError,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  tooLarge,
  tooMany,
  asyncHandler,
  errorMiddleware,
  installProcessGuards,
};
