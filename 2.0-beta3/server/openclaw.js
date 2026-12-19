// OpenClaw Gateway 探测：本机缓存 5 秒，远端不复用缓存。
const WebSocket = require('ws');
const net = require('net');
const config = require('./config');

const LOCAL_NOT_RUNNING = /ECONNREFUSED|ENOTFOUND|EADDRNOTAVAIL/;
const REMOTE_NOT_RUNNING =
  /ECONNREFUSED|ENOTFOUND|EADDRNOTAVAIL|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|EAI_AGAIN/;

function wsHostFor(ip) {
  return net.isIPv6(ip) ? `[${ip}]` : ip;
}

function probeGateway(host, { timeoutMs, handshakeTimeout, notRunning }) {
  return new Promise((resolve) => {
    let ws;
    let timer;
    let settled = false;
    const done = (running) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        if (ws) ws.terminate();
      } catch {}
      resolve(!!running);
    };
    timer = setTimeout(() => done(false), timeoutMs);
    try {
      ws = new WebSocket(`ws://${wsHostFor(host)}:${config.OPENCLAW_PORT}`, { handshakeTimeout });
      ws.on('open', () => done(true));
      ws.on('error', (err) => done(!notRunning.test((err && err.message) || '')));
    } catch {
      done(false);
    }
  });
}

let probeCache = { at: 0, running: null };
async function detectOpenClaw() {
  if (probeCache.running !== null && Date.now() - probeCache.at < 5000) {
    return { running: probeCache.running };
  }
  const running = await probeGateway('127.0.0.1', {
    timeoutMs: 2500,
    handshakeTimeout: 1500,
    notRunning: LOCAL_NOT_RUNNING,
  });
  probeCache = { at: Date.now(), running };
  return { running };
}

function probeOpenClaw(ip) {
  return probeGateway(ip, {
    timeoutMs: 3000,
    handshakeTimeout: 2000,
    notRunning: REMOTE_NOT_RUNNING,
  });
}

module.exports = { detectOpenClaw, probeOpenClaw };
