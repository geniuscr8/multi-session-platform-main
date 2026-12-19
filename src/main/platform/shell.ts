import { app, crashReporter, shell } from 'electron';
import type { ShellPort } from './types.js';

export function createShellAdapter(): ShellPort {
  return {
    openExternal: (url) => shell.openExternal(url),
    openPath: async (path) => {
      await shell.openPath(path);
    },
  };
}

/** Local-only crash dumps (plan Phase 20): never uploaded. */
export function startCrashReporter(crashDir: string): void {
  // Electron 45 removed the dumpsDirectory option; crashDumps is the
  // supported path override (must be set before start()).
  app.setPath('crashDumps', crashDir);
  crashReporter.start({
    uploadToServer: false,
    compress: false,
  });
}
