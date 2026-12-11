const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  config: () => ipcRenderer.invoke('config'),
  setServer: (url) => ipcRenderer.invoke('set-server', url),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
});
