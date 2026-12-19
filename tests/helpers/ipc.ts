import {
  StoreSetHolder,
  createStoreSet,
  recreateEncryptedStores,
} from '../../src/main/accounts/storeSet.js';
import { registerIpcHandlers } from '../../src/main/ipc/index.js';
import { WindowRegistry } from '../../src/main/windows/registry.js';
import { clearSession, closeAccountWindow, removeAccount } from '../../src/main/sessions/cleanup.js';
import { createPerf } from '../../src/main/system/perf.js';
import { FakeSession } from './fakes.js';
import type { AuditHook } from '../../src/main/ipc/handler.js';
import type { IpcMainPort } from '../../src/main/platform/types.js';
import type { ChannelId, ResponseMap } from '../../src/shared/ipc-contract.js';
import type { IpcResult } from '../../src/shared/types.js';
import { FakeApp, FakeHotkeyPort, FakeKdf, FakeWindowFactory } from './fakes.js';
import { HotkeyManager } from '../../src/main/system/hotkeys.js';
import { KeyCache } from '../../src/main/security/keyCache.js';
import { LockStateMachine } from '../../src/main/security/lockState.js';
import { createLockService } from '../../src/main/security/lockService.js';
import { EmailCopyService } from '../../src/main/features/emailCopy.js';
import { AuditLog } from '../../src/main/system/auditLog.js';
import { WorkspaceService } from '../../src/main/features/workspaces.js';
import { TemplateService, bulkOpenAccounts } from '../../src/main/features/templates.js';
import { BackupService } from '../../src/main/backup/autoBackup.js';
import type { Account } from '../../src/shared/types.js';
import { RestoreService } from '../../src/main/backup/restore.js';
import { SelfHealService } from '../../src/main/backup/selfHeal.js';
import { IntegrityService } from '../../src/main/backup/integrity.js';
import { RecoveryCenterService } from '../../src/main/features/recoveryCenter.js';
import { DiagnosticsService } from '../../src/main/features/diagnostics.js';
import { UpdateService } from '../../src/main/system/updater.js';
import type { UpdaterPort } from '../../src/main/platform/types.js';
import { AuditExportService } from '../../src/main/backup/auditExport.js';
import { AdblockService } from '../../src/main/features/adblock.js';
import { HealthScheduler } from '../../src/main/sessions/health.js';
import { CrashRecordService } from '../../src/main/system/crashRecord.js';
import { AppError } from '../../src/shared/errors.js';
import { wipeAllData } from '../../src/main/system/wipe.js';
import { STORE_KEY_LABELS } from '../../src/shared/constants.js';
import { HealthService } from '../../src/main/sessions/health.js';
import { BrowserToolsService } from '../../src/main/sessions/browserTools.js';
import type { BrowserToolsPort } from '../../src/main/platform/types.js';
import { FakeClipboard } from './fakes.js';
import { makeStorageContext } from './storage.js';

/** In-memory ipcMain capturing registered handlers. */
export class FakeIpcMain implements IpcMainPort {
  readonly handlers = new Map<
    string,
    (event: unknown, payload: unknown) => Promise<unknown>
  >();

  handle(
    channel: string,
    listener: (event: unknown, payload: unknown) => Promise<unknown>,
  ): void {
    this.handlers.set(channel, listener);
  }

  async invoke<C extends ChannelId>(
    channel: C,
    payload: unknown,
  ): Promise<IpcResult<ResponseMap[C]>> {
    const handler = this.handlers.get(channel);
    if (handler === undefined) throw new Error(`no handler registered for ${channel}`);
    return (await handler(undefined, payload)) as IpcResult<ResponseMap[C]>;
  }
}

export interface AuditCall {
  type: string;
  subjectId: string | null;
  detail: Record<string, string | number | boolean>;
}

export class RecordingAudit implements AuditHook {
  readonly calls: AuditCall[] = [];
  record(
    type: string,
    subjectId: string | null,
    detail: Record<string, string | number | boolean>,
  ): void {
    this.calls.push({ type, subjectId, detail });
  }
}

/** Full IPC stack over fake platform ports (Phase 4 integration tests). */
export function makeIpcHarness() {
  const ctx = makeStorageContext();
  const app = new FakeApp();
  let healServiceRef: SelfHealService | null = null;
  const storeSetDeps = {
    onMigrated: async () => {
      await healServiceRef?.runHealing();
    },
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    recovery: ctx.recovery,
    paths: ctx.paths,
    random: ctx.random,
  };
  const holder = new StoreSetHolder(createStoreSet(storeSetDeps, null));
  const audit = new RecordingAudit();
  const ipc = new FakeIpcMain();
  const registry = new WindowRegistry();
  const sessionPort = new FakeSession();
  const perf = createPerf({ app, clock: ctx.clock });
  perf.markReady();
  const keyCache = new KeyCache();
  const lockState = new LockStateMachine({ keyCache, clock: ctx.clock });
  const auditLog = new AuditLog({
    fs: ctx.fs,
    random: ctx.random,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    getKey: () => keyCache.getStoreKey(STORE_KEY_LABELS.audit),
    getConfig: () => holder.config.get(),
  });
  const auditHook = {
    record: (type: string, subjectId: string | null, detail: Record<string, string | number | boolean>): void => {
      audit.record(type, subjectId, detail);
      void auditLog.append(type, subjectId, detail).catch(() => undefined);
    },
  };
  const lock = createLockService({
    fs: ctx.fs,
    random: ctx.random,
    kdf: new FakeKdf(),
    clock: ctx.clock,
    paths: ctx.paths,
    lockState,
    keyCache,
    recovery: ctx.recovery,
    audit: auditHook,
    onUnlocked: async (ark) => {
      await recreateEncryptedStores(holder, storeSetDeps, ark);
    },
  });
  const openedAccountIds: string[] = [];
  const openedAccounts: Account[] = [];
  const hotkeyPort = new FakeHotkeyPort();
  const hotkeyCalls = { dashboard: 0, palette: 0 };
  const hotkeyManager = new HotkeyManager({
    hotkeys: hotkeyPort,
    logger: ctx.logger,
    onOpenDashboard: () => { hotkeyCalls.dashboard += 1; },
    onOpenPalette: () => { hotkeyCalls.palette += 1; },
  });
  const externalOpened: string[] = [];
  const clipboard = new FakeClipboard();
  const scheduledClears: Array<() => void> = [];
  const emailCopy = new EmailCopyService({
    clipboard,
    scheduler: {
      setTimeout: (fn) => {
        scheduledClears.push(fn);
        return scheduledClears.length;
      },
      clearTimeout: () => undefined,
    },
  });
  const wipeCalls = { closed: 0, quitAfter: 0, crashesOpened: [] as string[] };
  const health = new HealthService({
    windowFactory: new FakeWindowFactory(),
    sessionPort,
    shell: { openExternal: () => Promise.resolve(), openPath: () => Promise.resolve() },
    logger: ctx.logger,
    clock: ctx.clock,
    audit: auditHook,
    getConfig: () => holder.config.get(),
    updateAccount: async (id, patch) => {
      await holder.accounts.update(id, patch);
    },
    notifyExpired: () => undefined,
    isUnlocked: () => true,
  });
  const browserToolsPort: BrowserToolsPort = {
    executeJavaScript: () =>
      Promise.resolve({ url: '', title: '', text: '', links: [], meta: {} }),
    captureFullPage: () => Promise.resolve({ pngBase64: '', width: 0, height: 0 }),
    applyDeviceProfile: () => Promise.resolve(),
    startNetworkCapture: () => Promise.resolve(() => undefined),
  };
  const browserTools = new BrowserToolsService({
    registry,
    port: browserToolsPort,
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
  });
  const workspaces = new WorkspaceService({
    store: () => holder.workspaces,
    registry,
    getAccount: (id) => holder.accounts.get(id),
    openAccount: (account) => account.id,
    audit: auditHook,
    clock: ctx.clock,
    random: ctx.random,
    sleep: () => Promise.resolve(),
  });
  const templates = new TemplateService({
    store: () => holder.templates,
    getAccount: (id) => holder.accounts.get(id),
    openAccount: (account) => account.id,
    registry,
    audit: auditHook,
    clock: ctx.clock,
    random: ctx.random,
    sleep: () => Promise.resolve(),
  });
  const backupService = new BackupService({
    fs: ctx.fs,
    random: ctx.random,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    audit: auditHook,
    kdf: new FakeKdf(),
    getAppVersion: () => 'test',
    getAutoKey: () => {
      try {
        return keyCache.getStoreKey(STORE_KEY_LABELS.backup);
      } catch {
        throw new AppError('LOCK_APP_LOCKED');
      }
    },
    getAccounts: () => holder.accounts.list(),
    getGroups: () => holder.groups.list(),
    getConfig: () => holder.config.get(),
    getAuditRecords: () => auditLog.readAll(),
  });
  const restoreService = new RestoreService({
    backup: backupService,
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    random: ctx.random,
    audit: auditHook,
    accounts: () => holder.accounts,
    groups: () => holder.groups,
    config: () => holder.config,
    registry,
  });
  const crashRecord = new CrashRecordService({
    fs: ctx.fs,
    random: ctx.random,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    registry,
    getKey: () => keyCache.getStoreKey(STORE_KEY_LABELS.lastSession),
  });
  const storeKeyFor = (store: 'accounts' | 'groups' | 'config' | 'workspaces' | 'templates') => {
    try {
      return keyCache.getStoreKey(STORE_KEY_LABELS[store]);
    } catch {
      throw new AppError('LOCK_APP_LOCKED');
    }
  };
  const healService = new SelfHealService({
    fs: ctx.fs,
    random: ctx.random,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    audit: auditHook,
    recovery: ctx.recovery,
    backup: backupService,
    descriptors: IntegrityService.descriptors(ctx.paths, ctx.clock),
    getKeyForStore: storeKeyFor,
  });
  healServiceRef = healService;
  const integrityService = new IntegrityService({
    fs: ctx.fs,
    random: ctx.random,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    audit: auditHook,
    backup: backupService,
    heal: healService,
    descriptors: IntegrityService.descriptors(ctx.paths, ctx.clock),
    getKeyForStore: storeKeyFor,
    getPartitionKeys: () => holder.accounts.list().then((list) => list.map((a) => a.partitionKey)),
  });
  const auditExportService = new AuditExportService({
    auditLog,
    fs: ctx.fs,
    random: ctx.random,
    clock: ctx.clock,
    paths: ctx.paths,
    kdf: new FakeKdf(),
    getAppVersion: () => 'test',
    getConfig: () => holder.config.get(),
  });
  const recoveryCenter = new RecoveryCenterService({
    heal: healService,
    backup: backupService,
    restore: restoreService,
    auditLog,
    audit: auditHook,
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    registry,
    accounts: () => holder.accounts,
    groups: () => holder.groups,
    config: () => holder.config,
    workspaces: () => holder.workspaces,
    templates: () => holder.templates,
  });
  const fakeUpdaterPort: UpdaterPort = {
    setChannel: () => undefined,
    checkForUpdates: () => Promise.resolve(),
    quitAndInstall: () => undefined,
    on: () => undefined,
  };
  const updateService = new UpdateService({
    updater: fakeUpdaterPort,
    backup: backupService,
    audit: auditHook,
    logger: ctx.logger,
    isUnlocked: () => lockState.isUnlocked(),
    getConfig: () => holder.config.get(),
    setSkippedVersions: async (versions) => {
      await holder.config.set({ skippedVersions: versions });
    },
  });
  const diagnosticsService = new DiagnosticsService({
    app,
    perf,
    registry,
    recovery: ctx.recovery,
    integrity: integrityService,
    backup: backupService,
    hotkeys: hotkeyManager,
    healthScheduler: null,
    adblock: new AdblockService({
      fs: ctx.fs,
      clock: ctx.clock,
      logger: ctx.logger,
      paths: ctx.paths,
      getConfig: () => holder.config.get(),
      getSession: () => null,
      createEngine: () => Promise.resolve({ enableInSession: () => undefined }),
    }),
    clock: ctx.clock,
    startedAtMs: 0,
    electronVersion: 'test-electron',
    nodeVersion: 'test-node',
    getUpdateStatus: () => updateService.getStatus().state,
    counts: async () => ({
      accounts: (await holder.accounts.list()).length,
      groups: (await holder.groups.list()).length,
    }),
  });
  void HealthScheduler;
  const cleanupDeps = {
    registry,
    sessionPort,
    fs: ctx.fs,
    logger: ctx.logger,
    audit: auditHook,
    paths: ctx.paths,
    sleep: () => Promise.resolve(),
  };
  registerIpcHandlers({
    ipc,
    app,
    paths: ctx.paths,
    accounts: () => holder.accounts,
    groups: () => holder.groups,
    config: () => holder.config,
    registry,
    openAccount: (account) => {
      openedAccountIds.push(account.id);
      openedAccounts.push(account);
      return account.id;
    },
    removeAccount: (account, removePartition) =>
      removeAccount(account, removePartition, {
        ...cleanupDeps,
        removeFromStore: (id) => holder.accounts.remove(id),
      }),
    clearSession: (account) => clearSession(account, cleanupDeps),
    copyEmail: (email) => emailCopy.copy(email),
    openExternal: (url) => { externalOpened.push(url); return Promise.resolve(); },
    closeWindow: (id) => closeAccountWindow(id, cleanupDeps),
    perf,
    recovery: ctx.recovery,
    startedAtMs: 0,
    lock,
    health,
    browserTools,
    hotkeys: hotkeyManager,
    clock: ctx.clock,
    audit: auditHook,
    auditLog,
    auditExport: auditExportService,
    workspaces,
    templates,
    backup: backupService,
    restore: restoreService,
    integrity: integrityService,
    diagnostics: diagnosticsService,
    updates: updateService,
    crashRecovery: {
      crashRecord,
      center: recoveryCenter,
      getAccount: (id) => holder.accounts.get(id),
      openAccount: (account) => {
        openedAccounts.push(account);
        return account.id;
      },
      registry,
      sleep: () => Promise.resolve(),
    },
    openMany: (ids) =>
      bulkOpenAccounts(ids, {
        getAccount: (id) => holder.accounts.get(id),
        openAccount: (account) => account.id,
        registry,
        sleep: () => Promise.resolve(),
      }),
    appChannels: {
      app,
      paths: ctx.paths,
      clipboard,
      wipeAll: () => wipeAllData({ fs: ctx.fs, logger: ctx.logger, paths: ctx.paths }),
      isUnlocked: () => lockState.isUnlocked(),
      closeAllWindows: () => { wipeCalls.closed += 1; },
      quitAfterWipe: () => { wipeCalls.quitAfter += 1; },
      openCrashesFolder: () => { wipeCalls.crashesOpened.push(ctx.paths.crashesDir); return Promise.resolve(); },
    },
  });
  return { ipc, app, audit, ctx, holder, accounts: holder.accounts, groups: holder.groups, config: holder.config, registry, openedAccountIds, sessionPort, lock, keyCache, lockState, clipboard, scheduledClears, emailCopy, externalOpened, auditLog, workspaces, templates, backupService, restoreService, healService, integrityService, diagnosticsService, updateService, auditExportService, crashRecord, recoveryCenter, openedAccounts, hotkeyPort, hotkeyManager, hotkeyCalls, wipeCalls };
}
