// 固定窗口限流：全局按 IP / 路由按 path；桶数量硬上限 + 摊销清理，避免内存与 CPU 被打爆
const { normalizeIp } = require('./auth-utils');

const buckets = new Map();
const MAX_ENTRIES = 20000;
const CLEAN_EVERY = 1000;
let ops = 0;

function cleanupExpired(now) {
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

function evictOldest(excess) {
  if (excess <= 0) return;
  for (const key of buckets.keys()) {
    buckets.delete(key);
    if (--excess <= 0) break;
  }
}

function rateLimit({ windowMs = 60000, max = 60, message = '请求过于频繁，请稍后再试', keyBy = 'route' } = {}) {
  const scope = `${keyBy}:${max}:${windowMs}`;
  return (req, res, next) => {
    const now = Date.now();
    if (++ops % CLEAN_EVERY === 0) cleanupExpired(now);

    const ip = normalizeIp(req.ip);
    const key = keyBy === 'ip'
      ? `${scope}:${ip}`
      : `${scope}:${ip}:${req.method}:${req.baseUrl || ''}${req.path}`;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
      evictOldest(buckets.size - MAX_ENTRIES);
    }
    bucket.count++;

    if (bucket.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((bucket.resetAt - now) / 1000)));
      return res.status(429).json({ error: message, code: 'TOO_MANY_REQUESTS' });
    }
    next();
  };
}

function bucketCount() {
  return buckets.size;
}

module.exports = { rateLimit, bucketCount };
