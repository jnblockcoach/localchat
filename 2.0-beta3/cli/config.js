const path = require('path');
const os = require('os');
const { createConfigStore } = require('../shared/config-store');
const { parseServerAddress } = require('../shared/server-address');

const store = createConfigStore({
  envName: 'LOCALCHAT_CLI_CONFIG',
  defaultFile: path.join(os.homedir(), '.localchat', 'config.json'),
  defaults: { server: '127.0.0.1', port: 3000, tls: false },
  onError: (err) => console.error('保存配置失败:', err.message),
});

module.exports = { ...store, parseServerAddress };
