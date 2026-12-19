import { BrowserWindow } from 'electron';
import type { SecureWindowOptions, WindowFactoryPort, WindowHandle } from './types.js';

/**
 * Every BrowserWindow in the app is created here with the plan §4.1
 * settings locked in. Account windows pass no preloadPath/partition
 * handling beyond this factory — they never receive app privileges.
 */
export function createWindowFactory(): WindowFactoryPort {
  return {
    create(options: SecureWindowOptions): WindowHandle {
      const win = new BrowserWindow({
        ...(options.x !== undefined ? { x: options.x } : {}),
        ...(options.y !== undefined ? { y: options.y } : {}),
        width: options.width,
        height: options.height,
        title: options.title,
        show: options.show ?? true,
        webPreferences: {
          ...(options.preloadPath !== undefined ? { preload: options.preloadPath } : {}),
          ...(options.partition !== undefined ? { partition: options.partition } : {}),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
          webSecurity: true,
          webviewTag: false,
          allowRunningInsecureContent: false,
          experimentalFeatures: false,
          ...(options.javascript !== undefined ? { javascript: options.javascript } : {}),
        },
      });
      return {
        contents: win.webContents,
        loadURL: (url) => win.loadURL(url),
        loadFile: (path) => win.loadFile(path),
        getURL: () => win.webContents.getURL(),
        onClosed: (cb) => {
          win.on('closed', cb);
        },
        focus: () => win.focus(),
        isDestroyed: () => win.isDestroyed(),
        show: () => win.show(),
        hide: () => win.hide(),
        close: () => win.close(),
        webContentsId: () => win.webContents.id,
        send: (channel, payload) => win.webContents.send(channel, payload),
        getBounds: () => win.getBounds(),
        isMaximized: () => win.isMaximized(),
        maximize: () => win.maximize(),
        getZoomLevel: () => win.webContents.getZoomLevel(),
        setZoomLevel: (level) => win.webContents.setZoomLevel(level),
        onEvent: (event, cb) => {
          switch (event) {
            case 'resize':
              win.on('resize', cb);
              break;
            case 'move':
              win.on('move', cb);
              break;
            case 'maximize':
              win.on('maximize', cb);
              break;
            case 'unmaximize':
              win.on('unmaximize', cb);
              break;
          }
        },
        onDidFinishLoad: (cb) => {
          win.webContents.on('did-finish-load', cb);
        },
        onZoomChanged: (cb) => {
          win.webContents.on('zoom-changed', cb);
        },
        onBeforeInput: (cb) => {
          win.webContents.on('before-input-event', (event, input) => {
            if (cb({ key: input.key, control: input.control, meta: input.meta, alt: input.alt, shift: input.shift })) {
              event.preventDefault();
            }
          });
        },
        onCloseAttempt: (cb) => {
          win.on('close', (event) => {
            if (cb()) event.preventDefault();
          });
        },
      };
    },
  };
}
