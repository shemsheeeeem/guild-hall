'use strict';
const { contextBridge, ipcRenderer } = require('electron');
// Only the bundled offline page gets a bridge; the remote Guild Hall page gets nothing.
if (location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('guildHall', {
    retry: () => ipcRenderer.send('guild-hall:retry'),
    currentUrl: () => ipcRenderer.invoke('guild-hall:current-url'),
    setUrl: (url) => ipcRenderer.invoke('guild-hall:set-url', url),
  });
}
