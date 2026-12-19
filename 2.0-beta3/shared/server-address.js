// 服务器地址/参数解析：CLI 与便携版共用。
function parseServerAddress(value, currentTls = false) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) {
    const url = new URL(raw);
    let host = url.hostname;
    if (host.startsWith('[') && host.endsWith(']')) host = host.slice(1, -1);
    return {
      server: host,
      port: parseInt(url.port, 10) || (url.protocol === 'https:' ? 443 : 80),
      tls: url.protocol === 'https:',
    };
  }
  const bracketed = /^\[([^\]]+)\](?::(\d+))?$/.exec(raw);
  if (bracketed) {
    return {
      server: bracketed[1],
      port: bracketed[2] ? parseInt(bracketed[2], 10) : null,
      tls: currentTls,
    };
  }
  if ((raw.match(/:/g) || []).length === 1) {
    const [host, portText] = raw.split(':');
    return { server: host, port: portText ? parseInt(portText, 10) : null, tls: currentTls };
  }
  // 裸 IPv6 字面量（含多个冒号）或普通主机名
  return { server: raw, port: null, tls: currentTls };
}

function parseServerArgs(argv, saved = {}) {
  let server = saved.server || '127.0.0.1';
  let port = saved.port || 3000;
  let tls = !!saved.tls;
  const forceTls = argv.includes('--tls');

  const serverIdx = argv.indexOf('--server');
  if (serverIdx !== -1 && serverIdx + 1 < argv.length) {
    const parsed = parseServerAddress(argv[serverIdx + 1], tls);
    if (parsed) {
      server = parsed.server;
      if (parsed.port) port = parsed.port;
      tls = parsed.tls;
    }
  }
  const portIdx = argv.indexOf('--port');
  if (portIdx !== -1 && portIdx + 1 < argv.length) {
    port = parseInt(argv[portIdx + 1], 10) || port;
  }
  if (forceTls) tls = true;
  return { server, port, tls };
}

module.exports = { parseServerAddress, parseServerArgs };
