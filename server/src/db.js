// Tiny JSON-file database. Fine for hundreds of customers; swap for Postgres when you grow.
const fs = require('fs');
const path = require('path');

function openDb(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const file = path.join(dataDir, 'ivr-data.json');
  let data = { users: [], flows: {}, payments: [], calls: [], messages: [] };
  if (fs.existsSync(file)) {
    try { data = Object.assign(data, JSON.parse(fs.readFileSync(file, 'utf8'))); }
    catch (e) { fs.copyFileSync(file, file + '.corrupt-' + Date.now()); }
  }
  let timer = null;
  function save() {
    clearTimeout(timer);
    timer = setTimeout(flush, 50);
  }
  function flush() {
    clearTimeout(timer);
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
    fs.renameSync(tmp, file);
  }
  // keep logs bounded
  function trim() {
    if (data.calls.length > 20000) data.calls = data.calls.slice(-15000);
    if (data.messages.length > 20000) data.messages = data.messages.slice(-15000);
  }
  return { data, save: () => { trim(); save(); }, flush, file };
}

module.exports = { openDb };
