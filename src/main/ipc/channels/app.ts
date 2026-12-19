import { AppError } from '../../../shared/errors.js';
import type { AppPort, ClipboardPort } from '../../platform/types.js';
import type { AppPaths } from '../../system/paths.js';
import type { WipeResult } from '../../system/wipe.js';
import type { HandleFn } from '../handler.js';

export const WIPE_CONFIRM_PHRASE = 'WIPE-ALL-DATA';

export interface AppChannelDeps {
  app: AppPort;
  paths: AppPaths;
  clipboard: ClipboardPort;
  wipeAll: () => Promise<WipeResult>;
  isUnlocked: () => boolean;
  closeAllWindows: () => void;
  quitAfterWipe: () => void;
  openCrashesFolder: () => Promise<void>;
}

export function registerAppChannels(handle: HandleFn, deps: AppChannelDeps): void {
  handle('app:getVersion', () => ({
    version: deps.app.getVersion(),
    electron: process.versions.electron ?? '',
    node: process.versions.node ?? '',
  }));
  handle('app:getPaths', () => ({
    dataDir: deps.paths.dataDir,
    logsDir: deps.paths.logsDir,
    backupsDir: deps.paths.backupsDir,
  }));
  handle('app:quit', () => {
    deps.app.quit();
    return null;
  });
  handle('app:wipeAll', async ({ confirm }) => {
    if (!deps.isUnlocked()) throw new AppError('LOCK_APP_LOCKED');
    if (confirm !== WIPE_CONFIRM_PHRASE) throw new AppError('IPC_PAYLOAD_INVALID');
    deps.closeAllWindows();
    const result = await deps.wipeAll();
    if (result.failed.length > 0) throw new AppError('UNKNOWN_ERROR');
    deps.quitAfterWipe();
    return null;
  });
  handle('app:openCrashesFolder', async () => {
    await deps.openCrashesFolder();
    return null;
  });
  handle('app:copyText', async ({ text }) => {
    await deps.clipboard.writeText(text);
    return null;
  });
}
