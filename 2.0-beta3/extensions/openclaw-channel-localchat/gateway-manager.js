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
    this.currentHost = null;
    this.currentToken = null;
    this.timer = null;
    this.stopped = false;
  }

  async start() {
    const target = await this._resolveTarget();
    const ok = await this._activate(target.host, target.token, { fallback: true });
    if (!ok) throw new Error('Gateway 连接失败');

    this.timer = setInterval(() => {
      this._poll().catch((err) => this.log('[localchat] 互联配置轮询失败: ' + err.message));
    }, 30000);
    this.timer.unref?.();
    return this.gateway;
  }

  async _resolveTarget() {
    try {
      const target = await fetchGatewayTarget(this.cfg);
      if (target.acceptedCount > 0) {
        this.log(`[localchat] 使用互联 OpenClaw: ${target.host}${target.token ? '' : '（无 token，可能认证失败）'}`);
        if (target.acceptedCount > 1) {
          this.log(`[localchat] 检测到 ${target.acceptedCount} 个已互联，仅使用第一个: ${target.host}`);
        }
        return { host: target.host, token: target.token };
      }
    } catch (err) {
      this.log('[localchat] 查询互联配置失败（使用本机 OpenClaw）: ' + err.message);
    }
    return { host: '127.0.0.1', token: null };
  }

  // 只有新 Gateway 连接成功后才停止旧 Gateway，避免短暂断线变永久离线。
  async _connect(host, token) {
    const url = buildWsUrl(host, this.port);
    const next = new GatewayChat({ url, token: token || this.defaultToken, log: this.log });
    try {
      await next.start();
    } catch (err) {
      try { next.stop(); } catch {}
      throw err;
    }
    const old = this.gateway;
    this.gateway = next;
    this.onGatewayChange(next);
    if (old) {
      try { old.stop(); } catch {}
    }
    this.log(`[localchat] Gateway 已连接 (${url})`);
    return next;
  }

  async _activate(host, token, { fallback = true } = {}) {
    try {
      await this._connect(host, token);
      this.currentHost = host;
      this.currentToken = token;
      return true;
    } catch (err) {
      this.log(`[localchat] Gateway 连接失败 (${host}): ${err.message}`);
      if (!fallback || host === '127.0.0.1') return false;
      // 回退本机；如果本机已经健康在线，直接保留，避免每 30 秒重建一次。
      if (this.currentHost === '127.0.0.1' && this.gateway && this.gateway.ready) {
        this.log('[localchat] 保留现有本机 Gateway');
        return true;
      }
      try {
        await this._connect('127.0.0.1', null);
        this.currentHost = '127.0.0.1';
        this.currentToken = null;
        this.log('[localchat] 已回退本机 Gateway');
        return true;
      } catch (localErr) {
        this.log(`[localchat] 本机 Gateway 连接失败: ${localErr.message}`);
        return false;
      }
    }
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
    const nextToken = accepted.length > 0 ? accepted[0].token || null : null;
    const healthy = !!(this.gateway && this.gateway.ready);

    if (healthy && nextHost === this.currentHost && nextToken === this.currentToken) return;
    this.log(`[localchat] Gateway 状态变化: ${this.currentHost || '(未连接)'} -> ${nextHost}`);
    const ok = await this._activate(nextHost, nextToken, { fallback: true });
    if (!ok) this.log('[localchat] Gateway 切换失败，等待下一次轮询重试');
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (this.gateway) {
      try { this.gateway.stop(); } catch {}
      this.gateway = null;
    }
  }
}
