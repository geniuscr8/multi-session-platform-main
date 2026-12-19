import { join } from 'node:path';
import { APP_DIR } from '../../shared/constants.js';

/**
 * All application paths derive from one base directory. In production the
 * base is Electron's `userData` (`%APPDATA%\multi-session-app` on Windows,
 * `~/Library/Application Support/multi-session-app` on macOS,
 * `~/.config/multi-session-app` on Linux). Tests pass a fake base.
 */
export interface AppPaths {
  baseDir: string;
  dataDir: string;
  logsDir: string;
  backupsDir: string;
  partitionsDir: string;
  faviconsDir: string;
  adblockDir: string;
  crashesDir: string;
  auditDir: string;
  screenshotsDir: string;
  transactionsDir: string;
  accountsFile: string;
  groupsFile: string;
  configFile: string;
  accountsEncFile: string;
  groupsEncFile: string;
  configEncFile: string;
  templatesFile: string;
  workspacesFile: string;
  workspacesEncFile: string;
  templatesEncFile: string;
  lastSessionEncFile: string;
  masterKeyHeaderFile: string;
  masterKeyHeaderNewFile: string;
  securityEventsFile: string;
  lockFile: string;
}

export function createPaths(baseDir: string): AppPaths {
  const dataDir = join(baseDir, APP_DIR);
  return {
    baseDir,
    dataDir,
    logsDir: join(dataDir, 'logs'),
    backupsDir: join(dataDir, 'Backups'),
    partitionsDir: join(dataDir, 'Partitions'),
    faviconsDir: join(dataDir, 'favicons'),
    adblockDir: join(dataDir, 'adblock'),
    crashesDir: join(dataDir, 'crashes'),
    auditDir: join(dataDir, 'audit'),
    screenshotsDir: join(dataDir, 'Screenshots'),
    transactionsDir: join(dataDir, 'transactions'),
    accountsFile: join(dataDir, 'accounts.json'),
    groupsFile: join(dataDir, 'groups.json'),
    configFile: join(dataDir, 'config.json'),
    accountsEncFile: join(dataDir, 'accounts.enc'),
    groupsEncFile: join(dataDir, 'groups.enc'),
    configEncFile: join(dataDir, 'config.enc'),
    templatesFile: join(dataDir, 'templates.json'),
    workspacesFile: join(dataDir, 'workspaces.json'),
    workspacesEncFile: join(dataDir, 'workspaces.enc'),
    templatesEncFile: join(dataDir, 'templates.enc'),
    lastSessionEncFile: join(dataDir, 'last-session.enc'),
    masterKeyHeaderFile: join(dataDir, 'master.keyhdr'),
    masterKeyHeaderNewFile: join(dataDir, 'master.keyhdr.new'),
    securityEventsFile: join(dataDir, 'security-events.json'),
    lockFile: join(dataDir, '.lock'),
  };
}
