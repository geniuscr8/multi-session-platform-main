import type { BackupService } from '../../backup/autoBackup.js';
import type { RestoreService } from '../../backup/restore.js';
import type { HandleFn } from '../handler.js';

/** Backup channels (plan Phases 24–25). */
export function registerBackupChannels(
  handle: HandleFn,
  deps: { backup: BackupService; restore: RestoreService },
): void {
  handle('backup:list', () => deps.backup.list());
  handle('backup:create', ({ kind, password }) => deps.backup.createVerified(kind, password));
  handle('backup:verify', ({ filename, password }) => deps.backup.verify(filename, password));
  handle('backup:restore', ({ filename, mode, password }) =>
    deps.restore.restore(filename, mode, password),
  );
  handle('backup:delete', async ({ filename }) => {
    await deps.backup.delete(filename);
    return null;
  });
}
