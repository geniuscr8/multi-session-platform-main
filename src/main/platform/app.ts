import { app } from 'electron';
import type { AppMetrics, AppPort } from './types.js';
import { adaptElectronSession } from './session.js';

function metrics(): AppMetrics[] {
  return app.getAppMetrics().map((metric) => ({
    type: metric.type,
    memoryMb: Math.round(metric.memory.workingSetSize / 1024),
  }));
}

export function createAppAdapter(): AppPort {
  return {
    getVersion: () => app.getVersion(),
    getUserDataPath: () => app.getPath('userData'),
    isPackaged: () => app.isPackaged,
    quit: () => app.quit(),
    whenReady: () => app.whenReady(),
    onWindowAllClosed: (cb) => {
      app.on('window-all-closed', cb);
    },
    onWillQuit: (cb) => {
      app.on('will-quit', cb);
    },
    onBeforeQuit: (cb) => {
      app.on('before-quit', cb);
    },
    requestSingleInstanceLock: () => app.requestSingleInstanceLock(),
    onSecondInstance: (cb) => {
      app.on('second-instance', cb);
    },
    onActivate: (cb) => {
      app.on('activate', cb);
    },
    onSessionCreated: (cb) => {
      app.on('session-created', (session) => {
        cb(adaptElectronSession(session));
      });
    },
    getMetrics: metrics,
  };
}
