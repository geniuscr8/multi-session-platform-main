import { join } from 'node:path';
import type { Account } from '../../shared/types.js';
import type { AuditHook } from '../ipc/handler.js';
import type { FileSystemPort, SessionPort } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import type { WindowRegistry } from '../windows/registry.js';
import { derivePartition } from './partitions.js';

/**
 * Session lifecycle (plan Phase 7): close window → clear or delete →
 * never touch the partition folder on clear. A per-account mutex
 * serializes clear, open, and remove.
 */
export interface CleanupDeps {
  registry: WindowRegistry;
  sessionPort: SessionPort;
  fs: FileSystemPort;
  logger: Logger;
  audit: AuditHook;
  paths: AppPaths;
  sleep?: (ms: number) => Promise<void>;
}

const locks = new Map<string, Promise<unknown>>();

/** Serialize destructive session operations per account. */
export function withAccountLock<R>(id: string, fn: () => Promise<R>): Promise<R> {
  const previous = locks.get(id) ?? Promise.resolve();
  const run = previous.then(fn, fn);
  locks.set(
    id,
    run.then(
      () => undefined,
      () => undefined,
    ),
  );
  return run;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

/** Close the account window if open and wait for the `closed` event. */
export async function closeAccountWindow(id: string, deps: CleanupDeps): Promise<void> {
  const win = deps.registry.get(id);
  if (win === undefined) return;
  if (win.isDestroyed()) {
    deps.registry.delete(id);
    return;
  }
  const closed = new Promise<void>((resolve) => {
    win.onClosed(() => resolve());
  });
  win.close();
  await closed;
}

/**
 * Clear one account's saved session. The partition folder is never
 * deleted here. Sets healthStatus to unknown via the caller's update.
 */
export async function clearSession(account: Account, deps: CleanupDeps): Promise<void> {
  await withAccountLock(account.id, async () => {
    await closeAccountWindow(account.id, deps);
    const session = deps.sessionPort.fromPartition(derivePartition(account.partitionKey));
    await session.clearStorageData();
    await session.clearCache();
    await session.clearAuthCache();
    deps.audit.record('account.sessionClear', account.id, {});
    deps.logger.info('sessions.clear', 'session cleared');
  });
}

/**
 * Remove an account, optionally deleting its partition folder. The store
 * removal is never rolled back; a failed folder delete leaves an orphan
 * that Phase 28 cleans up.
 */
export async function removeAccount(
  account: Account,
  removePartition: boolean,
  deps: CleanupDeps & { removeFromStore: (id: string) => Promise<void> },
): Promise<void> {
  await withAccountLock(account.id, async () => {
    await closeAccountWindow(account.id, deps);
    await deps.removeFromStore(account.id);
    deps.audit.record('account.remove', account.id, {});
    if (!removePartition) return;

    const sleep = deps.sleep ?? defaultSleep;
    const dir = join(deps.paths.partitionsDir, account.partitionKey);
    await sleep(500);
    try {
      await deps.fs.removeRecursive(dir);
    } catch {
      await sleep(1000);
      try {
        await deps.fs.removeRecursive(dir);
      } catch {
        deps.logger.warn('sessions.remove', 'partition delete failed; orphan remains', {
          code: 'SESSION_CLEAR_FAILED',
        });
      }
    }
  });
}
