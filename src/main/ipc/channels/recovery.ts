import type { Account, WorkspaceOpenResult, WorkspaceSlot } from '../../../shared/types.js';
import type { CrashRecordService } from '../../system/crashRecord.js';
import type { RecoveryCenterService } from '../../features/recoveryCenter.js';
import type { WindowRegistry } from '../../windows/registry.js';
import type { HandleFn } from '../handler.js';

/** Crash recovery channels (plan Phase 26); rollback/repair arrive in Phase 31. */
export interface RecoveryChannelDeps {
  crashRecord: CrashRecordService;
  center: RecoveryCenterService;
  getAccount: (id: string) => Promise<Account>;
  openAccount: (account: Account) => string;
  registry: WindowRegistry;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export function registerRecoveryChannels(
  handle: HandleFn,
  deps: RecoveryChannelDeps,
): void {
  handle('recovery:crashHistory', async () => {
    const entries = deps.crashRecord.wasCrashed
      ? await deps.crashRecord.loadLastSession()
      : [];
    const summary = await deps.center.crashHistorySummary();
    return {
      crashedLastRun: deps.crashRecord.wasCrashed,
      entries,
      crashDumpCount: summary.crashDumpCount,
      crashEventCount: summary.crashEventCount,
      latestCrashAt: summary.latestCrashAt,
    };
  });

  handle('recovery:reopenLastSession', async ({ ids, ignore }) => {
    if (ignore === true) {
      await deps.crashRecord.clearLastSession();
      return { opened: 0, focused: 0, skipped: 0 };
    }
    const entries = await deps.crashRecord.loadLastSession();
    const wanted = ids !== undefined ? new Set(ids) : null;
    const sleep = deps.sleep ?? defaultSleep;
    const result: WorkspaceOpenResult = { opened: 0, focused: 0, skipped: 0 };
    let first = true;
    for (const slot of entries) {
      if (wanted !== null && !wanted.has(slot.accountId)) continue;
      let account: Account;
      try {
        account = await deps.getAccount(slot.accountId);
      } catch {
        result.skipped += 1;
        continue;
      }
      const existing = deps.registry.get(slot.accountId);
      if (existing !== undefined && !existing.isDestroyed()) {
        existing.focus();
        result.focused += 1;
        continue;
      }
      if (!first) await sleep(500);
      first = false;
      const withGeometry: Account = {
        ...account,
        windowState: {
          x: slot.x,
          y: slot.y,
          width: slot.width,
          height: slot.height,
          maximized: slot.maximized,
          zoomLevel: account.windowState?.zoomLevel ?? 0,
        },
      };
      deps.openAccount(withGeometry);
      result.opened += 1;
    }
    await deps.crashRecord.clearLastSession();
    return result;
  });

  handle('recovery:rollback', ({ filename, password }) =>
    deps.center.rollback(filename, password),
  );
  handle('recovery:repairStore', ({ store }) => deps.center.repairStore(store));
  handle('recovery:resetStore', ({ store, confirm }) =>
    deps.center.resetStore(store, confirm),
  );
}

export type { WorkspaceSlot };
