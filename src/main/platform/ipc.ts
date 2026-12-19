import { ipcMain } from 'electron';
import type { IpcMainPort } from './types.js';

/** Thin wrapper over Electron's ipcMain (plan §4.3 platform adapter). */
export function createIpcMainAdapter(): IpcMainPort {
  return {
    handle: (channel, listener) => {
      ipcMain.handle(channel, (event, payload: unknown) => listener(event, payload));
    },
  };
}
