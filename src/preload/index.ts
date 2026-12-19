import { contextBridge, ipcRenderer } from 'electron';
import { CHANNELS } from '../shared/ipc-contract.js';
import type { ChannelId, RequestMap, ResponseMap } from '../shared/ipc-contract.js';
import type { Api, IpcResult, NotificationEvent } from '../shared/types.js';

/**
 * Capability boundary (plan §4.1): only named, typed operations.
 * Never exposes ipcRenderer, Node globals, or raw Electron objects.
 */
function invoke<C extends ChannelId>(
  channel: C,
  payload: RequestMap[C],
): Promise<IpcResult<ResponseMap[C]>> {
  return ipcRenderer.invoke(channel, payload) as Promise<IpcResult<ResponseMap[C]>>;
}

const api: Api = {
  app: {
    getVersion: () => invoke(CHANNELS.app.getVersion, {}),
    getPaths: () => invoke(CHANNELS.app.getPaths, {}),
    quit: () => invoke(CHANNELS.app.quit, {}),
    wipeAll: (confirm) => invoke(CHANNELS.app.wipeAll, { confirm }),
    openCrashesFolder: () => invoke(CHANNELS.app.openCrashesFolder, {}),
    copyText: (text) => invoke(CHANNELS.app.copyText, { text }),
  },
  accounts: {
    list: () => invoke(CHANNELS.accounts.list, {}),
    get: (id) => invoke(CHANNELS.accounts.get, { id }),
    add: (input) => invoke(CHANNELS.accounts.add, input),
    update: (id, patch) => invoke(CHANNELS.accounts.update, { id, patch }),
    open: (id) => invoke(CHANNELS.accounts.open, { id }),
    copyEmail: (id) => invoke(CHANNELS.accounts.copyEmail, { id }),
    openExternal: (id) => invoke(CHANNELS.accounts.openExternal, { id }),
    openMany: (ids) => invoke(CHANNELS.accounts.openMany, { ids }),
    remove: (id, removePartition) => invoke(CHANNELS.accounts.remove, { id, ...(removePartition !== undefined ? { removePartition } : {}) }),
    reorder: (ids) => invoke(CHANNELS.accounts.reorder, { ids }),
  },
  sessions: {
    status: (id) => invoke(CHANNELS.sessions.status, { id }),
    checkNow: (id) => invoke(CHANNELS.sessions.checkNow, { id }),
    listOpen: () => invoke(CHANNELS.sessions.listOpen, {}),
    clear: (id) => invoke(CHANNELS.sessions.clear, { id }),
    closeWindow: (id) => invoke(CHANNELS.sessions.closeWindow, { id }),
    screenshot: (id) => invoke(CHANNELS.sessions.screenshot, { id }),
    extract: (id) => invoke(CHANNELS.sessions.extract, { id }),
    networkLog: (id, limit) =>
      invoke(CHANNELS.sessions.networkLog, { id, ...(limit !== undefined ? { limit } : {}) }),
    networkClear: (id) => invoke(CHANNELS.sessions.networkClear, { id }),
  },
  lock: {
    status: () => invoke(CHANNELS.lock.status, {}),
    setup: (password) => invoke(CHANNELS.lock.setup, { password }),
    unlock: (password) => invoke(CHANNELS.lock.unlock, { password }),
    lock: () => invoke(CHANNELS.lock.lock, {}),
    changePassword: (oldPassword, newPassword) =>
      invoke(CHANNELS.lock.changePassword, { oldPassword, newPassword }),
  },
  groups: {
    list: () => invoke(CHANNELS.groups.list, {}),
    add: (input) => invoke(CHANNELS.groups.add, input),
    update: (id, patch) => invoke(CHANNELS.groups.update, { id, patch }),
    remove: (id) => invoke(CHANNELS.groups.remove, { id }),
  },
  settings: {
    get: () => invoke(CHANNELS.settings.get, {}),
    set: (patch) => invoke(CHANNELS.settings.set, { patch }),
    reset: () => invoke(CHANNELS.settings.reset, {}),
  },
  workspaces: {
    list: () => invoke(CHANNELS.workspaces.list, {}),
    save: (label) => invoke(CHANNELS.workspaces.save, { label }),
    open: (id) => invoke(CHANNELS.workspaces.open, { id }),
    update: (id, patch) => invoke(CHANNELS.workspaces.update, { id, patch }),
    remove: (id) => invoke(CHANNELS.workspaces.remove, { id }),
  },
  templates: {
    list: () => invoke(CHANNELS.templates.list, {}),
    add: (input) => invoke(CHANNELS.templates.add, input),
    remove: (id) => invoke(CHANNELS.templates.remove, { id }),
    apply: (id) => invoke(CHANNELS.templates.apply, { id }),
  },
  backup: {
    list: () => invoke(CHANNELS.backup.list, {}),
    create: (input) => invoke(CHANNELS.backup.create, input),
    verify: (input) => invoke(CHANNELS.backup.verify, input),
    restore: (input) => invoke(CHANNELS.backup.restore, input),
    delete: (filename) => invoke(CHANNELS.backup.delete, { filename }),
  },
  recovery: {
    crashHistory: () => invoke(CHANNELS.recovery.crashHistory, {}),
    reopenLastSession: (input) => invoke(CHANNELS.recovery.reopenLastSession, input),
    rollback: (input) => invoke(CHANNELS.recovery.rollback, input),
    repairStore: (store) => invoke(CHANNELS.recovery.repairStore, { store }),
    resetStore: (store, confirm) => invoke(CHANNELS.recovery.resetStore, { store, confirm }),
  },
  integrity: {
    run: () => invoke(CHANNELS.integrity.run, {}),
    report: () => invoke(CHANNELS.integrity.report, {}),
    cleanOrphans: () => invoke(CHANNELS.integrity.cleanOrphans, {}),
    dismissHealReport: () => invoke(CHANNELS.integrity.dismissHealReport, {}),
  },
  update: {
    status: () => invoke(CHANNELS.update.status, {}),
    check: () => invoke(CHANNELS.update.check, {}),
    install: () => invoke(CHANNELS.update.install, {}),
    skipVersion: (version) => invoke(CHANNELS.update.skipVersion, { version }),
  },
  diagnostics: {
    snapshot: () => invoke(CHANNELS.diagnostics.snapshot, {}),
  },
  audit: {
    list: (query) => invoke(CHANNELS.audit.list, query),
    export: (input) => invoke(CHANNELS.audit.export, input),
    verify: () => invoke(CHANNELS.audit.verify, {}),
  },
  notifications: {
    on: (cb) => {
      const listener = (_event: unknown, payload: NotificationEvent): void => {
        cb(payload);
      };
      ipcRenderer.on(CHANNELS.notifications.event, listener);
      return () => {
        ipcRenderer.removeListener(CHANNELS.notifications.event, listener);
      };
    },
  },
};

contextBridge.exposeInMainWorld('api', api);
