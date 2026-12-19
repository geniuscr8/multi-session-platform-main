import { autoUpdater } from 'electron-updater';
import type { UpdaterPort } from './types.js';

/**
 * electron-updater adapter (plan Phase 33): GitHub Releases feed,
 * auto-download on, never auto-install. Integrity relies on HTTPS +
 * the release SHA-512 until code signing exists.
 * `MSP_UPDATE_FEED_URL` overrides the feed with a generic provider
 * (used by the mock-feed e2e on desktop).
 */
export function createUpdaterAdapter(): UpdaterPort {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = false;
  const feedUrl = process.env['MSP_UPDATE_FEED_URL'];
  if (feedUrl !== undefined && feedUrl !== '') {
    autoUpdater.setFeedURL({ provider: 'generic', url: feedUrl });
  }
  return {
    setChannel: (channel) => {
      autoUpdater.channel = channel;
    },
    checkForUpdates: async () => {
      await autoUpdater.checkForUpdates();
    },
    quitAndInstall: () => {
      autoUpdater.quitAndInstall();
    },
    on: (event, callback) => {
      autoUpdater.on(event, callback);
    },
  };
}
