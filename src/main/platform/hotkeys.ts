import { globalShortcut } from 'electron';
import type { HotkeyPort } from './types.js';

export function createHotkeyAdapter(): HotkeyPort {
  return {
    register: (accelerator, callback) => globalShortcut.register(accelerator, callback),
    unregisterAll: () => globalShortcut.unregisterAll(),
    isRegistered: (accelerator) => globalShortcut.isRegistered(accelerator),
  };
}
