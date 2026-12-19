// 纯消息工具：会话 key 等（无 SDK / 网络依赖）
import { DEFAULT_AGENT } from './config.js';

export function buildSessionKey(inbound, agent = DEFAULT_AGENT) {
  const kind = inbound.type === 'private' ? 'dm' : 'group';
  return `agent:${agent}:localchat:${kind}:${inbound.chatId}`;
}
