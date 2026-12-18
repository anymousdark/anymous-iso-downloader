'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getInfo: () => ipcRenderer.invoke('app:info'),
  setEdition: (edition) => ipcRenderer.invoke('app:set-edition', edition),
  listDir: (dir) => ipcRenderer.invoke('fs:list-dir', dir),
  makeDir: (parent, name) => ipcRenderer.invoke('fs:make-dir', parent, name),
  inspect: (dir) => ipcRenderer.invoke('download:inspect', dir),
  start: (dir) => ipcRenderer.invoke('download:start', dir),
  pause: () => ipcRenderer.invoke('download:pause'),
  cancel: () => ipcRenderer.invoke('download:cancel'),
  clean: (dir) => ipcRenderer.invoke('download:clean', dir),
  removeFinal: (dir) => ipcRenderer.invoke('download:remove-final', dir),
  openFolder: (dir) => ipcRenderer.invoke('shell:open-folder', dir),
  copy: (text) => ipcRenderer.invoke('clipboard:write', text),
  onEvent: (callback) => {
    const listener = (_event, data) => callback(data);
    ipcRenderer.on('download:event', listener);
    return () => ipcRenderer.removeListener('download:event', listener);
  },
});
