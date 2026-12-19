import { join } from 'node:path';
import { AppError } from '../../shared/errors.js';
import type { AccountsStore } from '../accounts/store.js';
import { seedGroups, type GroupStore } from '../accounts/groupStore.js';
import type { ConfigStore } from '../accounts/configStore.js';
import type { TemplateStore } from './templates.js';
import type { WorkspaceStore } from './workspaces.js';
import type { BackupService } from '../backup/autoBackup.js';
import type { RestoreService } from '../backup/restore.js';
import type { SelfHealService, HealableStore } from '../backup/selfHeal.js';
import type { AuditHook } from '../ipc/handler.js';
import type { BackupRestoreResult, HealEvent } from '../../shared/types.js';
import type { ClockPort, FileSystemPort } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import type { WindowRegistry } from '../windows/registry.js';
import type { AuditLog } from '../system/auditLog.js';

/**
 * Recovery Center operations (plan Phase 31): store repair/reset with
 * typed confirmation and a verified pre-reset backup, rollback via a
 * replace restore (which itself writes a pre-rollback backup), crash
 * dump pruning, and crash/heal history from the audit log.
 */
export interface RecoveryCenterDeps {
  heal: SelfHealService;
  backup: BackupService;
  restore: RestoreService;
  auditLog: AuditLog;
  audit: AuditHook;
  fs: FileSystemPort;
  clock: ClockPort;
  logger: Logger;
  paths: AppPaths;
  registry: WindowRegistry;
  accounts: () => AccountsStore;
  groups: () => GroupStore;
  config: () => ConfigStore;
  workspaces: () => WorkspaceStore;
  templates: () => TemplateStore;
}

export interface CrashHistorySummary {
  crashDumpCount: number;
  crashEventCount: number;
  latestCrashAt: string | null;
}

const DUMP_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;
export const RESET_CONFIRM_PREFIX = 'RESET ';

export function resetPhraseFor(store: string): string {
  return `${RESET_CONFIRM_PREFIX}${store.toUpperCase()}`;
}

export class RecoveryCenterService {
  constructor(private readonly deps: RecoveryCenterDeps) {}

  /** Re-run healing for all stores (per-store repair shares the pass). */
  async repairStore(store: string): Promise<{ events: HealEvent[] }> {
    void store;
    const events = await this.deps.heal.runHealing();
    return { events };
  }

  async resetStore(storeName: string, confirm: string): Promise<{ backup: string }> {
    const store = storeName as HealableStore;
    if (confirm !== resetPhraseFor(store)) {
      throw new AppError('IPC_PAYLOAD_INVALID', 'typed confirmation does not match');
    }
    const preReset = await this.deps.backup.createVerified('pre-restore');
    const { accounts, groups, config, workspaces, templates, registry, audit, clock } = this.deps;

    switch (store) {
      case 'accounts':
        registry.closeAll();
        await accounts().save([]);
        break;
      case 'groups':
        await groups().saveAll(seedGroups(clock));
        break;
      case 'config':
        await config().reset();
        break;
      case 'workspaces':
        await workspaces().saveAll([]);
        break;
      case 'templates':
        await templates().saveAll([]);
        break;
      default:
        throw new AppError('IPC_PAYLOAD_INVALID', 'unknown store');
    }
    audit.record('store.reset', null, { source: 'manual-reset' });
    return { backup: preReset.filename };
  }

  async rollback(filename: string, password?: string): Promise<BackupRestoreResult> {
    return this.deps.restore.restore(filename, 'replace', password, 'pre-rollback');
  }

  async crashHistorySummary(): Promise<CrashHistorySummary> {
    const { fs, paths, clock, auditLog, logger } = this.deps;
    // Prune dumps older than 90 days.
    try {
      await fs.mkdir(paths.crashesDir);
      const names = await fs.readdir(paths.crashesDir);
      const now = clock.now().getTime();
      for (const name of names) {
        const info = await fs.stat(join(paths.crashesDir, name)).catch(() => null);
        if (info !== null && now - info.mtimeMs > DUMP_RETENTION_MS) {
          await fs.remove(join(paths.crashesDir, name)).catch(() => undefined);
        }
      }
    } catch {
      logger.debug('recovery.crashes', 'crash dump pruning skipped');
    }
    const dumpCount = (await fs.readdir(paths.crashesDir).catch(() => [] as string[])).length;
    const crashes = await auditLog
      .list({ types: ['crash.detected'] })
      .catch(() => ({ entries: [], total: 0 }));
    return {
      crashDumpCount: dumpCount,
      crashEventCount: crashes.total,
      latestCrashAt: crashes.entries[0]?.at ?? null,
    };
  }
}
