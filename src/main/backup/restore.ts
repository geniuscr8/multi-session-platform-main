import { AppError } from '../../shared/errors.js';
import { writeAtomic } from '../accounts/atomicWrite.js';
import type { AccountsStore } from '../accounts/store.js';
import type { GroupStore } from '../accounts/groupStore.js';
import type { ConfigStore } from '../accounts/configStore.js';
import type { AuditHook } from '../ipc/handler.js';
import type { ClockPort, FileSystemPort, RandomSource } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import type { WindowRegistry } from '../windows/registry.js';
import { newPartitionKey } from '../sessions/partitions.js';
import type { BackupService } from './autoBackup.js';
import type { BackupManifest, BackupPayload } from './bundle.js';
import type { BackupKind } from '../../shared/types.js';
import type { Account, BackupRestoreResult, Group } from '../../shared/types.js';

/**
 * Guided restore (plan Phase 25): pre-restore backup first, journal
 * transaction, merge or replace, post-restore validation, and rollback
 * to the pre-restore state on failure. Restored accounts always require
 * a fresh sign-in: partitions are never backed up.
 */
export interface RestoreServiceDeps {
  backup: BackupService;
  fs: FileSystemPort;
  clock: ClockPort;
  logger: Logger;
  paths: AppPaths;
  random: RandomSource;
  audit: AuditHook;
  accounts: () => AccountsStore;
  groups: () => GroupStore;
  config: () => ConfigStore;
  registry: WindowRegistry;
}

export type RestoreMode = 'merge' | 'replace';

const MARKER = 'restore.json';

function uniqueRestoredId(base: string, taken: ReadonlySet<string>): string {
  let candidate = `${base}-restored`.slice(0, 60);
  let n = 1;
  while (taken.has(candidate)) {
    const suffix = `-restored-${n}`;
    candidate = `${base.slice(0, 60 - suffix.length)}${suffix}`;
    n += 1;
  }
  return candidate;
}

export class RestoreService {
  constructor(private readonly deps: RestoreServiceDeps) {}

  async restore(
    filename: string,
    mode: RestoreMode,
    password?: string,
    preBackupKind: BackupKind = 'pre-restore',
  ): Promise<BackupRestoreResult> {
    const { backup, fs, paths, clock } = this.deps;
    const { payload } = await backup.decryptFile(filename, password);

    const preRestore = await backup.createVerified(preBackupKind);

    const markerPath = `${paths.transactionsDir}/${MARKER}`;
    await fs.mkdir(paths.transactionsDir);
    await writeAtomic(
      fs,
      markerPath,
      `${JSON.stringify({ operation: 'restore', file: filename, mode, at: clock.nowIso() })}\n`,
    );

    try {
      const result = await this.applyPayload(payload, mode);
      await this.validateAfterRestore();
      await fs.remove(markerPath);
      this.deps.audit.record('backup.restore', null, { count: result.restoredAccounts });
      return result;
    } catch (error) {
      this.deps.logger.warn('backup.restore', 'restore failed; rolling back', {
        message: error instanceof Error ? error.message : 'unknown',
      });
      try {
        const rollback = await backup.decryptFile(preRestore.filename);
        await this.applyPayload(rollback.payload, 'replace');
        await this.validateAfterRestore();
        await fs.remove(markerPath);
      } catch {
        await this.copyAsFailed();
        await fs.remove(markerPath).catch(() => undefined);
        throw new AppError('UNKNOWN_ERROR', 'restore and rollback both failed; copies saved as .failed');
      }
      throw error instanceof AppError ? error : new AppError('UNKNOWN_ERROR');
    }
  }

  private async copyAsFailed(): Promise<void> {
    const { fs, paths, clock } = this.deps;
    const stamp = clock.nowIso().replace(/[:.]/g, '-');
    for (const file of [paths.accountsEncFile, paths.groupsEncFile, paths.configEncFile]) {
      if (await fs.exists(file)) {
        const bytes = await fs.readBytes(file).catch(() => null);
        if (bytes !== null) {
          await fs.writeBytes(`${file}.failed.${stamp}`, bytes).catch(() => undefined);
        }
      }
    }
  }

  private async applyPayload(
    payload: BackupPayload,
    mode: RestoreMode,
  ): Promise<BackupRestoreResult> {
    const { accounts, groups, config, registry } = this.deps;
    const renamed: string[] = [];

    if (mode === 'replace') {
      await accounts().save(payload.accounts);
      await groups().saveAll(payload.groups);
      await config().save(payload.config);
      const keep = new Set(payload.accounts.map((a) => a.id));
      for (const id of registry.list()) {
        if (!keep.has(id)) registry.get(id)?.close();
      }
      return { restoredAccounts: payload.accounts.length, renamed };
    }

    // Merge: no overwrites.
    const currentAccounts = await accounts().list();
    const currentGroups = await groups().list();
    const mergedAccounts = [...currentAccounts];
    const takenIds = new Set(mergedAccounts.map((a) => a.id));
    const takenKeys = new Set(mergedAccounts.map((a) => a.partitionKey));
    const groupIds = new Set(currentGroups.map((g) => g.id));

    const mergedGroups: Group[] = [...currentGroups];
    for (const group of payload.groups) {
      if (!groupIds.has(group.id)) {
        mergedGroups.push(group);
        groupIds.add(group.id);
      }
    }

    for (const incoming of payload.accounts) {
      let account: Account = { ...incoming };
      if (takenIds.has(account.id)) {
        const newId = uniqueRestoredId(account.id, takenIds);
        renamed.push(newId);
        account = { ...account, id: newId };
      }
      if (takenKeys.has(account.partitionKey)) {
        let key = newPartitionKey(this.deps.random);
        while (takenKeys.has(key)) key = newPartitionKey(this.deps.random);
        account = { ...account, partitionKey: key };
      }
      if (account.group !== null && !groupIds.has(account.group)) {
        account = { ...account, group: null };
      }
      takenIds.add(account.id);
      takenKeys.add(account.partitionKey);
      mergedAccounts.push({ ...account, sortOrder: mergedAccounts.length });
    }

    await groups().saveAll(mergedGroups);
    await accounts().save(mergedAccounts);
    return { restoredAccounts: payload.accounts.length, renamed };
  }

  private async validateAfterRestore(): Promise<void> {
    const accounts = await this.deps.accounts().list();
    const groups = await this.deps.groups().list();
    await this.deps.config().get();
    const groupIds = new Set(groups.map((g) => g.id));
    for (const account of accounts) {
      if (account.group !== null && !groupIds.has(account.group)) {
        throw new AppError('STORE_CORRUPT', 'restored account references a missing group');
      }
    }
  }
}

export type { BackupManifest };
