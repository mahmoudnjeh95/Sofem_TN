'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('sofemDesktop', {
  getConfig:     ()       => ipcRenderer.invoke('get-config'),
  setConfig:     (data)   => ipcRenderer.invoke('set-config', data),
  getServerUrl:  ()       => ipcRenderer.invoke('get-server-url'),
  restartServer: ()       => ipcRenderer.invoke('restart-server'),
  onServerDown:  (cb)     => ipcRenderer.on('server-down', cb),
  isDesktop: true,
});
