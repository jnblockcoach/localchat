// OpenClaw LocalChat Channel 插件：连接编排（连接器 + Gateway 管理器 + 消息链路）
import { createChatChannelPlugin } from 'openclaw/plugin-sdk/channel-core';
import { getChatChannelMeta } from 'openclaw/plugin-sdk/channel-plugin-common';
import { LocalChatConnector } from './connector.js';
import { GatewayManager } from './gateway-manager.js';
import { CHANNEL_ID, resolveAccount, configAdapter } from './config.js';
import { handleInbound } from './inbound.js';

// 模块级单例：startAccount 可能被 gateway 多次调用，避免多套连接互踢
let sharedConnector = null;
let sharedGateway = null;
let sharedPeerPoll = null;
let sharedManager = null;

function createLog(ctx) {
  return (message) => {
    try {
      const logger = ctx.runtime && ctx.runtime.logging
        ? ctx.runtime.logging.getChildLogger({ plugin: CHANNEL_ID })
        : null;
      if (logger && logger.info) logger.info(message);
      else console.log(message);
    } catch {
      console.log(message);
    }
  };
}

// 注册 AI 消息处理（注意：AI 账号在插件启动后才注册时，轮询成功后也必须调用）
function attachInbound({ connector, manager, log }) {
  connector.onMessage((inbound) => {
    handleInbound({ connector, gateway: manager.gateway, inbound }).catch((err) => {
      log(`[localchat] inbound 处理失败: ${err.message}`);
    });
  });
}

export const localChatPlugin = createChatChannelPlugin({
  base: {
    id: CHANNEL_ID,
    meta: getChatChannelMeta(CHANNEL_ID),
    capabilities: {
      chatTypes: ['direct', 'group'],
      threads: false,
      blockStreaming: false,
    },
    reload: { configPrefixes: ['channels.localchat'] },
    configSchema: {
      type: 'object',
      additionalProperties: true,
      properties: {
        serverUrl: { type: 'string' },
        botUserId: { type: ['integer', 'null'] },
        botUsername: { type: 'string' },
        mentionOnly: { type: 'boolean' },
      },
    },
    config: configAdapter,
    setup: {
      label: 'LocalChat',
      description: '连接局域网 LocalChat 服务器，把 AI 接入聊天',
      getAccountParams: () => ['serverUrl'],
    },
    // gateway 适配器必须放在 base 内
    gateway: {
      startAccount: async (ctx) => {
        const account = resolveAccount(ctx.cfg);

        // 复用已建立的连接（gateway 重启/恢复时会重复调用 startAccount）
        if (sharedConnector && sharedGateway) {
          ctx.connector = sharedConnector;
          ctx.gateway = sharedGateway;
          if (sharedPeerPoll) ctx.peerPollTimer = sharedPeerPoll;
          if (sharedManager) ctx.gatewayManager = sharedManager;
          if (ctx.ready) ctx.ready();
          return;
        }

        const log = createLog(ctx);
        const manager = new GatewayManager({
          cfg: ctx.cfg,
          log,
          onGatewayChange: (gateway) => {
            ctx.gateway = gateway;
            sharedGateway = gateway;
          },
        });
        await manager.start();
        ctx.gatewayManager = manager;
        sharedManager = manager;
        ctx.peerPollTimer = manager.timer;
        sharedPeerPoll = manager.timer;

        const connector = new LocalChatConnector({
          serverUrl: account.serverUrl,
          botUserId: account.botUserId,
          botUsername: account.botUsername,
          mentionOnly: account.mentionOnly,
          log,
        });

        const started = await connector.start();
        if (!started) {
          // AI 助理尚未手工注册：轮询等待；注册成功后连接并接上消息处理
          connector._pollTimer = setInterval(async () => {
            if (manager.stopped) return;
            try {
              const ok = await connector.start();
              if (ok) {
                clearInterval(connector._pollTimer);
                connector._pollTimer = null;
                attachInbound({ connector, manager, log });
                log('[localchat] AI 助理已注册并连接');
              }
            } catch (err) {
              log('[localchat] 轮询检查失败: ' + err.message);
            }
          }, 30000);
          connector._pollTimer.unref?.();
          ctx.connector = connector;
          ctx.gateway = manager.gateway;
          sharedConnector = connector;
          sharedGateway = manager.gateway;
          if (ctx.ready) ctx.ready();
          return;
        }

        attachInbound({ connector, manager, log });
        ctx.connector = connector;
        ctx.gateway = manager.gateway;
        sharedConnector = connector;
        sharedGateway = manager.gateway;
        if (ctx.ready) ctx.ready();
      },

      stopAccount: async (ctx) => {
        if (ctx.connector) {
          if (ctx.connector._pollTimer) clearInterval(ctx.connector._pollTimer);
          ctx.connector.stop();
        }
        if (ctx.gatewayManager) ctx.gatewayManager.stop();
        else if (ctx.gateway) {
          try {
            ctx.gateway.stop();
          } catch {}
        }
        if (ctx.peerPollTimer) clearInterval(ctx.peerPollTimer);
        if (sharedPeerPoll) {
          clearInterval(sharedPeerPoll);
          sharedPeerPoll = null;
        }
        sharedConnector = null;
        sharedGateway = null;
        sharedManager = null;
      },
    },
  },

  // 连接测试阶段：默认允许所有局域网用户；正式版应改为 DM 配对审批
  security: {
    dm: {
      channelKey: 'localchat:dm',
      resolvePolicy: () => 'allow',
      resolveAllowFrom: () => ['*'],
    },
  },
});
