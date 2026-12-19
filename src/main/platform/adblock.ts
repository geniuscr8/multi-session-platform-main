import { ElectronBlocker } from '@cliqz/adblocker-electron';
import type { AdblockEngineLike } from '../features/adblock.js';

/** Production engine adapter over @cliqz/adblocker-electron. */
export function createElectronBlockerEngine(listsText: string[]): Promise<AdblockEngineLike> {
  const blocker = ElectronBlocker.parse(listsText.join('\n'));
  return Promise.resolve({
    enableInSession(session) {
      blocker.enableBlockingInSession(session as Electron.Session);
    },
  });
}
