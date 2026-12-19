#!/usr/bin/env node

const config = require('./config');
const { parseServerAddress } = require('./config');
const Client = require('./client');
const TerminalUI = require('./term');

function showHelp() {
  console.log(`
  LocalChat - 局域网即时通讯
  ============================

  用法:
    localchat                       连接 localhost:3000
    localchat --server <host>       指定服务器地址
    localchat --port <port>         指定端口
    localchat --server <host:port>  同时指定地址和端口
    localchat --server https://host:port  使用 HTTPS/WSS
    localchat --tls                 使用 HTTPS/WSS（配合 --server）
    localchat --help                显示帮助

  示例:
    localchat
    localchat --server 192.168.1.100
    localchat --server 192.168.1.100 --port 8080
    localchat --server https://192.168.1.100:3443
    localchat --server 192.168.1.100 --tls
  `);
}

// 解析命令行参数（保留已保存的 server/port/tls；仅连接成功后才保存）
function parseArgs(argv = process.argv.slice(2)) {
  const saved = config.load();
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

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) return showHelp();

  const { server, port, tls } = parseArgs(argv);
  const client = new Client(server, port, tls);
  const ui = new TerminalUI(client);
  // 登录界面成功连上服务器后，才把地址写入配置
  ui.onServerReachable = () => config.save({ server, port, tls });
  await ui.run();
}

if (require.main === module) {
  main().catch((err) => {
    console.error('启动失败:', err.message);
    process.exit(1);
  });
}

module.exports = { parseArgs };
