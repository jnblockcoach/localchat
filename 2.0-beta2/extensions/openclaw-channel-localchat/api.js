// 通过 HTTP 访问 LocalChat（不依赖 connector 连接状态；5 秒超时）
import { resolveAccount } from './config.js';

export async function connectorApi(cfg, path, { timeoutMs = 5000 } = {}) {
  const account = resolveAccount(cfg);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${account.serverUrl}${path}`, { signal: controller.signal });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// 读取已确认的互联 OpenClaw；无互联时返回本机
export async function fetchGatewayTarget(cfg) {
  const res = await connectorApi(cfg, '/api/ai/peers');
  if (!res || !Array.isArray(res.peers)) return { host: '127.0.0.1', token: null, acceptedCount: 0 };
  const accepted = res.peers.filter((p) => p.status === 'accepted');
  if (accepted.length === 0) return { host: '127.0.0.1', token: null, acceptedCount: 0 };
  return {
    host: accepted[0].ip,
    token: accepted[0].token || null,
    acceptedCount: accepted.length,
  };
}
