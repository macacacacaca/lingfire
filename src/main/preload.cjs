const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('app', {
  onView: (show) => ipcRenderer.on('view', (_event, view) => show(view)),
  onLive: (show) => ipcRenderer.on('live', (_event, live) => show(live)),
  loop: (name) => ipcRenderer.invoke('loop', name),
  send: (action, value) => ipcRenderer.send('action', action, value),
});
