// OpenClaw 插件配置与常量（纯函数，无 SDK 依赖，便于测试）
export const CHANNEL_ID = 'localchat';
export const DEFAULT_AGENT = 'main';
export const DEFAULT_SERVER_URL = 'http://127.0.0.1:3000';
export const OPENCLAW_PORT = 18789;

export function resolveAccount(cfg) {
  const channel = (cfg && cfg.channels && cfg.channels.localchat) || {};
  return {
    accountId: 'default',
    enabled: true,
    configured: Boolean(channel.serverUrl),
    serverUrl: String(channel.serverUrl || DEFAULT_SERVER_URL).replace(/\/+$/, ''),
    botUserId: channel.botUserId ?? null,
    botUsername: channel.botUsername || 'AI助手',
    mentionOnly: channel.mentionOnly !== false,
  };
}

export const configAdapter = {
  listAccountIds: () => ['default'],
  resolveAccount: (cfg) => resolveAccount(cfg),
  defaultAccountId: () => 'default',
  isConfigured: (account) => account.configured,
  resolveAllowFrom: () => ['*'],
  resolveDefaultTo: () => null,
};

export function getGatewaySettings(cfg) {
  const gateway = (cfg && cfg.gateway) || {};
  return {
    port: gateway.port || OPENCLAW_PORT,
    token: (gateway.auth && gateway.auth.token) || null,
  };
}

// IPv6 主机在 URL 中需要方括号
export function buildWsUrl(host, port) {
  const value = String(host || '127.0.0.1');
  const wrapped = value.includes(':') && !value.startsWith('[') ? `[${value}]` : value;
  return `ws://${wrapped}:${port}`;
}
