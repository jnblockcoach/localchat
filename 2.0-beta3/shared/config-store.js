// 极简 JSON 配置存储：CLI/便携版共用。
const fs = require('fs');
const path = require('path');

function createConfigStore({ envName, defaultFile, defaults, onError = () => {} }) {
  const configPath = process.env[envName] || defaultFile;

  function load() {
    try {
      if (fs.existsSync(configPath)) {
        const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        return { ...defaults, ...data };
      }
    } catch {}
    return { ...defaults };
  }

  function save(data) {
    try {
      fs.mkdirSync(path.dirname(configPath), { recursive: true });
      fs.writeFileSync(configPath, JSON.stringify({ ...load(), ...data }, null, 2));
    } catch (err) {
      onError(err);
    }
  }

  return { path: configPath, load, save };
}

module.exports = { createConfigStore };
