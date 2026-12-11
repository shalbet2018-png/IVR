const { app, BrowserWindow, ipcMain, shell, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

let apiBase = null;
let mode = 'local';
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function readSettings() {
  try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; }
}
function writeSettings(s) {
  fs.mkdirSync(path.dirname(settingsFile()), { recursive: true });
  fs.writeFileSync(settingsFile(), JSON.stringify(s, null, 2));
}
function builtInConfig() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')); } catch { return {}; }
}

async function startBackend() {
  const saved = (readSettings().serverUrl || '').trim();
  const url = saved === 'local' ? '' : (saved || builtInConfig().serverUrl || '').trim().replace(/\/$/, '');
  if (url) { apiBase = url; mode = 'online'; return; }
  // No online server configured: run a private test server inside the app.
  const { createApp, loadConfig } = require('./server/app');
  const dataDir = path.join(app.getPath('userData'), 'local-server');
  const cfg = loadConfig({ DATA_DIR: dataDir, APP_SECRET: 'local-' + app.getPath('userData'), TRIAL_DAYS: '0', PRICE_KES: '1500' });
  const srv = createApp(cfg);
  await new Promise((resolve) => { const s = srv.listen(0, '127.0.0.1', () => { apiBase = `http://127.0.0.1:${s.address().port}`; resolve(); }); });
  mode = 'local';
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 1000, minHeight: 640,
    title: 'SimuFlow IVR', backgroundColor: '#f5f6f8',
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}

ipcMain.handle('config', () => ({ apiBase, mode, version: app.getVersion(), serverUrl: mode === 'online' ? apiBase : '' }));
ipcMain.handle('set-server', (e, url) => {
  const s = readSettings();
  s.serverUrl = String(url || '').trim();
  writeSettings(s);
  app.relaunch();
  app.exit(0);
});
ipcMain.handle('open-external', (e, url) => { if (/^https?:/.test(url)) shell.openExternal(url); });

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  await startBackend();
  createWindow();
});
app.on('window-all-closed', () => app.quit());
