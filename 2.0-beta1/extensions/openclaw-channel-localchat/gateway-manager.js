// Gateway 生命周期：本机/互联选择、连接失败回退、互联配置轮询切换
import { GatewayChat } from './gateway-client.js';
import { connectorApi, fetchGatewayTarget } from './api.js';
import { getGatewaySettings, buildWsUrl } from './config.js';

export class GatewayManager {
  constructor({ cfg, log, onGatewayChange = () => {} }) {
    const settings = getGatewaySettings(cfg);
    this.cfg = cfg;
    this.log = log;
    this.onGatewayChange = onGatewayChange;
    this.port = settings.port;
    this.defaultToken = settings.token;
    this.gateway = null;
    this.currentHost = '127.0.0.1';
    this.timer = null;
    this.stopped = false;
  }

  async start() {
    let host = '127.0.0.1';
    let token = null;
    try {
      const target = await fetchGatewayTarget(this.cfg);
      if (target.acceptedCount > 0) {
        host = target.host;
        token = target.token;
        this.log(`[localchat] 使用互联 OpenClaw: ${host}${token ? '' : '（无 token，可能认证失败）'}`);
        if (target.acceptedCount > 1) {
          this.log(`[localchat] 检测到 ${target.acceptedCount} 个已互联，仅使用第一个: ${host}`);
        }
      }
    } catch (err) {
      this.log('[localchat] 查询互联配置失败（使用本机 OpenClaw）: ' + err.message);
    }

    this.currentHost = host;
    try {
      await this._connect(host, token);
    } catch (err) {
      if (host !== '127.0.0.1') {
        this.log(`[localchat] 远程 Gateway 连接失败（${err.message}），回退本机`);
        this.currentHost = '127.0.0.1';
        await this._connect('127.0.0.1', null);
      } else {
        this.log(`[localchat] Gateway 连接失败: ${err.message}`);
        throw err;
      }
    }

    this.timer = setInterval(() => {
      this._poll().catch((err) => this.log('[localchat] 互联配置轮询失败: ' + err.message));
    }, 30000);
    this.timer.unref?.();
    return this.gateway;
  }

  async _connect(host, token) {
    const url = buildWsUrl(host, this.port);
    if (this.gateway) {
      try {
        this.gateway.stop();
      } catch {}
    }
    const gateway = new GatewayChat({ url, token: token || this.defaultToken, log: this.log });
    await gateway.start();
    this.gateway = gateway;
    this.onGatewayChange(gateway);
    this.log(`[localchat] Gateway 已连接 (${url})`);
    return gateway;
  }

  async _poll() {
    if (this.stopped) return;
    const res = await connectorApi(this.cfg, '/api/ai/peers');
    if (this.stopped || !res) return;
    const peers = Array.isArray(res.peers) ? res.peers : [];
    const accepted = peers.filter((p) => p.status === 'accepted');
    if (accepted.length > 1) {
      this.log(`[localchat] 检测到 ${accepted.length} 个已互联，仅使用第一个: ${accepted[0].ip}`);
    }
    const nextHost = accepted.length > 0 ? accepted[0].ip : '127.0.0.1';
    if (nextHost === this.currentHost) return;
    this.log(`[localchat] 互联配置变化: ${this.currentHost} -> ${nextHost}，切换 Gateway`);
    this.currentHost = nextHost;
    await this._connect(nextHost, accepted.length > 0 ? accepted[0].token || null : null);
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.gateway) {
      try {
        this.gateway.stop();
      } catch {}
      this.gateway = null;
    }
  }
}
