import { join } from 'node:path';
import type { FileSystemPort } from '../platform/types.js';
import type { Logger } from './logger.js';
import type { AppPaths } from './paths.js';

/**
 * Wipe all data (plan Phase 20): deletes everything under the data
 * directory except logs/. Success is reported only when every deletion
 * succeeds; failures list the remaining paths for manual deletion.
 * Note: OS-level copies (shadow copies, SSD remnants) are out of scope —
 * deletion is not a forensic guarantee (§6.1).
 */
export interface WipeDeps {
  fs: FileSystemPort;
  logger: Logger;
  paths: AppPaths;
}

export interface WipeResult {
  deleted: string[];
  failed: string[];
}

const ENC_PATTERN = /\.enc(?:\.bak\.\d+|\.corrupt\..*)?$/;

export async function wipeAllData(deps: WipeDeps): Promise<WipeResult> {
  const { fs, paths, logger } = deps;
  const deleted: string[] = [];
  const failed: string[] = [];

  const targets = new Set<string>([
    paths.masterKeyHeaderFile,
    paths.masterKeyHeaderNewFile,
    paths.accountsFile,
    paths.groupsFile,
    paths.configFile,
    paths.accountsEncFile,
    paths.groupsEncFile,
    paths.configEncFile,
    paths.workspacesEncFile,
    paths.templatesEncFile,
    paths.lastSessionEncFile,
    paths.securityEventsFile,
    paths.lockFile,
    paths.auditDir,
    paths.transactionsDir,
    paths.partitionsDir,
    paths.backupsDir,
    paths.faviconsDir,
    paths.adblockDir,
    paths.crashesDir,
  ]);

  // Catch any other encrypted/backup artifacts in the data directory.
  const entries = await fs.readdir(paths.dataDir).catch(() => [] as string[]);
  for (const entry of entries) {
    if (ENC_PATTERN.test(entry) || entry.endsWith('.enc')) {
      targets.add(join(paths.dataDir, entry));
    }
  }

  for (const target of targets) {
    try {
      await fs.removeRecursive(target);
      deleted.push(target);
    } catch {
      failed.push(target);
      logger.warn('app.wipe', 'failed to delete path', { path: target });
    }
  }

  return { deleted, failed };
}
