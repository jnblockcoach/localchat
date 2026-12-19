// AI 回复链路：LocalChat 消息 → Gateway 会话 → 分段发回 LocalChat
import { splitReply, chunkDelayMs, fitNotice, TRUNC_NOTICE, REPLY_CHUNK_LIMIT } from './reply-utils.js';
import { buildSessionKey } from './message-utils.js';

export async function handleInbound({ connector, gateway, inbound }) {
  const sessionKey = buildSessionKey(inbound);
  const replyText = await gateway.sendChat({ sessionKey, message: inbound.content });
  let chunks = splitReply(String(replyText || '').trim());
  if (chunks.length === 0) return;

  const truncated = chunks.length > REPLY_CHUNK_LIMIT;
  if (truncated) chunks = chunks.slice(0, REPLY_CHUNK_LIMIT);
  const suffix = chunks.length > 1 ? ` …（共 ${chunks.length} 段${truncated ? '，已截断' : ''}）` : '';
  connector.log(`[localchat:outbound] ${inbound.type} chat=${inbound.chatId}: ${chunks[0].slice(0, 60)}${suffix}`);

  for (let i = 0; i < chunks.length; i++) {
    const delay = chunkDelayMs(i);
    if (delay > 0) await new Promise((r) => setTimeout(r, delay));
    let content = chunks[i];
    // 截断提示必须塞进单条上限内
    if (truncated && i === chunks.length - 1) content = fitNotice(content, TRUNC_NOTICE);
    const ok = connector.sendText({ type: inbound.type, chatId: inbound.chatId, content });
    if (!ok) {
      connector.log(`[localchat] 分段发送中断（连接断开），剩余 ${chunks.length - i - 1} 段被丢弃`);
      break;
    }
  }
}
