/**
 * What Daffodils ERP's pages may ask of the desktop app (window.ilmDesktop).
 * Only these calls cross over; the pages never get Node or the file system.
 * Other computers on the school network open the same pages in a browser
 * and do not have window.ilmDesktop, so desktop-only screens stay hidden
 * there.
 */
const { contextBridge, ipcRenderer } = require('electron');

const call = (channel) => (...args) => ipcRenderer.invoke(channel, ...args);

contextBridge.exposeInMainWorld('ilmDesktop', {
  isDesktop: true,
  info: call('app:info'),
  // licence
  licenseCheck: call('license:check'),
  licenseActivate: call('license:activate'),
  licenseFromFile: call('license:fromFile'),
  licenseOpen: call('license:open'),
  // first run
  setupCreate: call('setup:create'),
  setupImport: call('setup:import'),
  setupRestore: call('setup:restore'),
  setupDone: call('setup:done'),
  setupStatus: call('setup:status'),
  // forgotten passwords (no emailed code offline)
  adminsList: call('admins:list'),
  resetPassword: call('password:reset'),
  openPasswordReset: call('password:open'),
  // backups and data
  backupNow: call('backup:now'),
  backupSaveAs: call('backup:saveAs'),
  backupList: call('backup:list'),
  backupRestore: call('backup:restore'),
  openDataFolder: call('data:openFolder'),
  openLogsFolder: call('logs:openFolder'),
  // other computers on the school network
  setLan: call('lan:set'),
  copyText: call('clipboard:write'),
  quit: call('app:quit'),
  restart: call('app:restart'),
  // the SQL Server copy (the connection string never comes back to the page)
  sqlServer: {
    status: call('sqlServer:status'),
    read: call('sqlServer:read'),
    test: call('sqlServer:test'),
    createDatabase: call('sqlServer:createDatabase'),
    start: call('sqlServer:start'),
    stop: call('sqlServer:stop'),
    syncNow: call('sqlServer:syncNow'),
    copyAll: call('sqlServer:copyAll'),
    compare: call('sqlServer:compare'),
    prepareComputer: call('sqlServer:prepareComputer'),
    restore: call('sqlServer:restore'),
    onProgress: (fn) => {
      const handler = (_e, p) => fn(p);
      ipcRenderer.on('sqlServer:progress', handler);
      return () => ipcRenderer.removeListener('sqlServer:progress', handler);
    },
  },
  // new versions
  updates: {
    check: call('updates:check'),
    install: call('updates:install'),
    fromFile: call('updates:fromFile'),
    onProgress: (fn) => {
      const handler = (_e, p) => fn(p);
      ipcRenderer.on('updates:progress', handler);
      return () => ipcRenderer.removeListener('updates:progress', handler);
    },
  },
  onStatus: (fn) => {
    const handler = (_e, text) => fn(text);
    ipcRenderer.on('status', handler);
    return () => ipcRenderer.removeListener('status', handler);
  },
});
