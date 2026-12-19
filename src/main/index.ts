import { join } from 'node:path';
import {
  StoreSetHolder,
  createStoreSet,
  recreateEncryptedStores,
} from './accounts/storeSet.js';
import { defaultConfig } from '../shared/types.js';
import { RecoveryRegistry } from './accounts/recovery.js';
import { createAppAdapter } from './platform/app.js';
import { createClock } from './platform/clock.js';
import { createFileSystemAdapter } from './platform/fs.js';
import { createIpcMainAdapter } from './platform/ipc.js';
import { createRandomSource } from './platform/random.js';
import { createSessionAdapter } from './platform/session.js';
import { createShellAdapter } from './platform/shell.js';
import { createWindowFactory } from './platform/windowFactory.js';
import { AuditLog } from './system/auditLog.js';
import { STORE_KEY_LABELS } from '../shared/constants.js';
import { registerIpcHandlers } from './ipc/index.js';
import { createArgon2idKdf } from './security/argon2kdf.js';
import { KeyCache } from './security/keyCache.js';
import { LockStateMachine } from './security/lockState.js';
import { createLockService } from './security/lockService.js';
import { recoverInterruptedPasswordChange } from './security/masterKeyHeader.js';
import { clearSession, closeAccountWindow, removeAccount } from './sessions/cleanup.js';
import { createLogger } from './system/logger.js';
import { createPerf } from './system/perf.js';
import { createPaths } from './system/paths.js';
import { openAccountWindow } from './windows/account.js';
import { createDashboardWindow, isDashboardUrl } from './windows/dashboard.js';
import { applySessionPolicy } from './windows/policies.js';
import { createLockWindow, createSetupWindow } from './windows/screens.js';
import { createPowerAdapter } from './platform/powerMonitor.js';
import { createAutoLock } from './security/autoLock.js';
import { createHotkeyAdapter } from './platform/hotkeys.js';
import { HotkeyManager } from './system/hotkeys.js';
import { createTrayAdapter } from './platform/tray.js';
import { TrayManager } from './system/tray.js';
import { createNotificationAdapter } from './platform/notifications.js';
import { NotificationService } from './system/notifications.js';
import { HealthService, HealthScheduler } from './sessions/health.js';
import { BrowserToolsService } from './sessions/browserTools.js';
import { createBrowserToolsAdapter } from './platform/browserTools.js';
import { BackupService, AutoBackupScheduler } from './backup/autoBackup.js';
import { RestoreService } from './backup/restore.js';
import { SelfHealService } from './backup/selfHeal.js';
import { IntegrityService } from './backup/integrity.js';
import { RecoveryCenterService } from './features/recoveryCenter.js';
import { DiagnosticsService } from './features/diagnostics.js';
import { UpdateService } from './system/updater.js';
import { createUpdaterAdapter } from './platform/updater.js';
import { AuditExportService } from './backup/auditExport.js';
import { CrashRecordService } from './system/crashRecord.js';
import { AppError } from '../shared/errors.js';
import { WorkspaceService } from './features/workspaces.js';
import { TemplateService, bulkOpenAccounts } from './features/templates.js';
import { AdblockService } from './features/adblock.js';
import { createElectronBlockerEngine } from './platform/adblock.js';
import { wipeAllData } from './system/wipe.js';
import { isDevToolsShortcut } from './system/hardening.js';
import { startCrashReporter } from './platform/shell.js';
import { Menu } from 'electron';
import type { AppChannelDeps } from './ipc/channels/app.js';
import { createScreenAdapter } from './platform/screen.js';
import { createWindowStateTracker } from './windows/windowState.js';
import { registerPrivilegedSchemes, createFaviconProtocol } from './platform/protocol.js';
import { FaviconService } from './features/favicon.js';
import { createClipboardAdapter } from './platform/clipboard.js';
import { EmailCopyService } from './features/emailCopy.js';
import { WindowRegistry } from './windows/registry.js';
import type { WindowHandle } from './platform/types.js';

/**
 * Entry file (allowed to touch Electron wiring directly, plan §4.3).
 */
const appAdapter = createAppAdapter();
const windowFactory = createWindowFactory();
registerPrivilegedSchemes();
const hasSingleInstanceLock = appAdapter.requestSingleInstanceLock();
if (!hasSingleInstanceLock) appAdapter.quit();

let dashboard: WindowHandle | null = null;
let setupWindow: WindowHandle | null = null;
let lockWindow: WindowHandle | null = null;
let dashboardDeps: { devUrl?: string; loadFile: string; onCloseAttempt?: () => boolean } | null = null;
let setupDeps: Parameters<typeof createSetupWindow>[0] | null = null;
let lockDeps: Parameters<typeof createLockWindow>[0] | null = null;

function closeWindow(win: WindowHandle | null): void {
  if (win !== null && !win.isDestroyed()) win.close();
}

function showSetupWindow(): void {
  if (setupWindow !== null && !setupWindow.isDestroyed()) {
    setupWindow.focus();
    return;
  }
  if (setupDeps === null) return;
  setupWindow = createSetupWindow(setupDeps);
  setupWindow.onClosed(() => {
    setupWindow = null;
  });
}

function showLockWindow(): void {
  if (lockWindow !== null && !lockWindow.isDestroyed()) {
    lockWindow.focus();
    return;
  }
  if (lockDeps === null) return;
  lockWindow = createLockWindow(lockDeps);
  lockWindow.onClosed(() => {
    lockWindow = null;
  });
}

function createDashboard(): void {
  if (dashboard !== null && !dashboard.isDestroyed()) {
    dashboard.show();
    dashboard.focus();
    return;
  }
  // DevTools blocking is registered per-window after creation below.
  if (dashboardDeps === null) return;
  dashboard = createDashboardWindow({
    windowFactory,
    preloadPath: join(__dirname, '../preload/index.js'),
    ...(dashboardDeps.devUrl !== undefined ? { devUrl: dashboardDeps.devUrl } : {}),
    ...(dashboardDeps.onCloseAttempt !== undefined ? { onCloseAttempt: dashboardDeps.onCloseAttempt } : {}),
    loadFile: dashboardDeps.loadFile,
    logger: activeLogger,
    shell: createShellAdapter(),
  });
  dashboard.onClosed(() => {
    dashboard = null;
  });
  if (appAdapter.isPackaged()) {
    dashboard.onBeforeInput((input) => isDevToolsShortcut(input));
  }
}

appAdapter.onWindowAllClosed(() => {
  // Cross-platform adaptation: macOS convention is to stay running until
  // Cmd+Q; Windows/Linux quit when the last window closes.
  if (process.platform !== 'darwin') {
    appAdapter.quit();
  }
});

appAdapter.onActivate(() => {
  createDashboard();
});

// Replaced in the ready handler; declared for closures that run later.
let activeLogger: ReturnType<typeof createLogger> = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
  flush: () => Promise.resolve(),
};

void appAdapter.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return;
  const paths = createPaths(appAdapter.getUserDataPath());
  const fs = createFileSystemAdapter();
  const clock = createClock();
  await fs.mkdir(paths.dataDir);
  const logger = createLogger({
    fs,
    clock,
    logsDir: paths.logsDir,
    userDataDir: paths.dataDir,
    homeDir: process.env['HOME'] ?? process.env['USERPROFILE'] ?? '',
    includeDebug: !appAdapter.isPackaged(),
  });
  activeLogger = logger;
  logger.info('app.start', 'Multi-Session Platform starting', {
    version: appAdapter.getVersion(),
  });

  const recovery = new RecoveryRegistry();
  const interrupted = await recoverInterruptedPasswordChange({ fs, paths });
  if (interrupted !== 'none') {
    logger.warn('app.start', 'recovered interrupted password change', {
      result: interrupted,
    });
  }
  const registry = new WindowRegistry();
  const browserTools = new BrowserToolsService({
    registry,
    port: createBrowserToolsAdapter(),
    fs,
    clock,
    logger,
    paths,
  });
  const screenAdapter = createScreenAdapter();
  let healthScheduler: HealthScheduler | null = null;
  let healServiceRef: SelfHealService | null = null;
  let integrityServiceRef: IntegrityService | null = null;
  let backupScheduler: AutoBackupScheduler | null = null;
  const keyCache = new KeyCache();
  const crashRecord = new CrashRecordService({
    fs,
    random: createRandomSource(),
    clock,
    logger,
    paths,
    registry,
    getKey: () => keyCache.getStoreKey(STORE_KEY_LABELS.lastSession),
    pid: process.pid,
  });
  void crashRecord.checkOnStartup();
  registry.onChange(() => crashRecord.recordNow());
  appAdapter.onBeforeQuit(() => {
    void crashRecord.clearOnQuit();
  });
  const lockState = new LockStateMachine({
    keyCache,
    clock,
    onLock: () => {
      crashRecord.suspend();
      healthScheduler?.stop();
      backupScheduler?.stop();
      registry.closeAll();
      closeWindow(dashboard);
      dashboard = null;
      showLockWindow();
    },
  });
  const configuredAtBoot = await fs.exists(paths.masterKeyHeaderFile);
  if (configuredAtBoot) lockState.markConfigured();
  const guardLocked = () => lockState.isConfigured() && !lockState.isUnlocked();
  const storeSetDeps = {
    fs,
    clock,
    logger,
    recovery,
    paths,
    random: createRandomSource(),
    guardLocked,
    onMigrated: async () => {
      await healServiceRef?.runHealing();
    },
  };
  const holder = new StoreSetHolder(createStoreSet(storeSetDeps, null));
  let config = configuredAtBoot ? defaultConfig() : await holder.config.get();
  createFaviconProtocol(paths.faviconsDir, fs);
  const adblockService = new AdblockService({
    fs,
    clock,
    logger,
    paths,
    getConfig: () => holder.config.get(),
    getSession: (partition) => createSessionAdapter().rawFromPartition(partition),
    createEngine: createElectronBlockerEngine,
  });
  const faviconService = new FaviconService({
    fs,
    clock,
    logger,
    paths,
    getConfig: () => holder.config.get(),
  });
  const hotkeyManager = new HotkeyManager({
    hotkeys: createHotkeyAdapter(),
    logger,
    onOpenDashboard: () => {
      if (lockState.isConfigured() && !lockState.isUnlocked()) {
        showLockWindow();
        return;
      }
      createDashboard();
      dashboard?.show();
    },
    onOpenPalette: () => {
      if (lockState.isConfigured() && !lockState.isUnlocked()) {
        showLockWindow();
        return;
      }
      createDashboard();
      dashboard?.show();
      dashboard?.send('notifications:event', {
        type: 'openPalette',
        title: '',
        body: '',
        at: clock.nowIso(),
      });
    },
  });
  hotkeyManager.registerAll(config.hotkeys);
  appAdapter.onWillQuit(() => {
    quitting = true;
    trayManager.destroy();
    hotkeyManager.unregisterAll();
  });
  const auditLog = new AuditLog({
    fs,
    random: createRandomSource(),
    clock,
    logger,
    paths,
    getKey: () => keyCache.getStoreKey(STORE_KEY_LABELS.audit),
    getConfig: () => holder.config.get(),
  });
  const auditHook = {
    record: (type: string, subjectId: string | null, detail: Record<string, string | number | boolean>): void => {
      void auditLog.append(type, subjectId, detail).catch(() => undefined);
    },
  };
  const lock = createLockService({
    fs,
    random: createRandomSource(),
    kdf: createArgon2idKdf(),
    clock,
    paths,
    lockState,
    keyCache,
    recovery,
    audit: auditHook,
    onUnlocked: async (ark) => {
      await recreateEncryptedStores(holder, storeSetDeps, ark);
      config = await holder.config.get();
      if (crashRecord.consumeCrashFlag()) {
        auditHook.record('crash.detected', null, {});
      }
      hotkeyManager.reregister(config.hotkeys);
      if (config.crashDumpsEnabled && !crashStarted) {
        crashStarted = true;
        await fs.mkdir(paths.crashesDir);
        startCrashReporter(paths.crashesDir);
      }
      closeWindow(lockWindow);
      lockWindow = null;
      createDashboard();
      crashRecord.resume();
      healthScheduler?.start();
      backupScheduler?.start();
      void integrityServiceRef?.runIntegrityCheck().catch(() => undefined);
      updateServiceRef?.start();
      setTimeout(() => {
        void updateServiceRef?.check();
      }, 30_000);
    },
    onSetupCompleted: () => {
      closeWindow(setupWindow);
      setupWindow = null;
      showLockWindow();
    },
  });
  const shell = createShellAdapter();
  const sessionPort = createSessionAdapter();
  const startedAtMs = clock.monotonicMs();
  const perf = createPerf({ app: appAdapter, clock });
  perf.markReady();
  const cleanupDeps = {
    registry,
    sessionPort,
    fs,
    logger,
    audit: auditHook,
    paths,
  };
  const devUrl = process.env['ELECTRON_RENDERER_URL'];
  const preloadPath = join(__dirname, '../preload/index.js');
  dashboardDeps = {
    ...(devUrl !== undefined ? { devUrl: `${devUrl}/dashboard/index.html` } : {}),
    loadFile: join(__dirname, '../renderer/dashboard/index.html'),
  };
  setupDeps = {
    windowFactory,
    preloadPath,
    loadFile: join(__dirname, '../renderer/setup/index.html'),
    ...(devUrl !== undefined ? { devUrl: `${devUrl}/setup/index.html` } : {}),
    logger,
    shell,
  };
  lockDeps = {
    windowFactory,
    preloadPath,
    loadFile: join(__dirname, '../renderer/lock/index.html'),
    ...(devUrl !== undefined ? { devUrl: `${devUrl}/lock/index.html` } : {}),
    logger,
    shell,
  };

  dashboardDeps.onCloseAttempt = () => {
    if (quitting) return false;
    if (!config.closeToTray || !trayManager.active) return false;
    dashboard?.hide();
    if (config.lockOnTray) void lock.lock();
    return true;
  };

  // Every partition gets its policy before any content loads (SEC-11).
  const policyDeps = {
    logger,
    shell,
    allowExternalBrowserForPopups: config.allowExternalBrowserForPopups,
    isDashboardUrl: (url: string) => isDashboardUrl(url, devUrl),
    openPopup: () => false,
  };
  appAdapter.onSessionCreated((session) => {
    applySessionPolicy(session, policyDeps);
  });

  let quitting = false;
  const notifications = new NotificationService({
    notifications: createNotificationAdapter(),
    getConfig: () => holder.config.get(),
    focusDashboard: () => {
      if (lockState.isConfigured() && !lockState.isUnlocked()) {
        showLockWindow();
        return;
      }
      createDashboard();
      dashboard?.show();
      dashboard?.focus();
    },
  });
  const focusDashboardWindow = (): void => {
    if (lockState.isConfigured() && !lockState.isUnlocked()) {
      showLockWindow();
      return;
    }
    createDashboard();
    dashboard?.show();
    dashboard?.focus();
  };
  const trayManager = new TrayManager({
    trayPort: createTrayAdapter(),
    iconPath: join(__dirname, '../../assets/icons/tray.ico'),
    logger,
    getAccounts: () => holder.accounts.list(),
    getConfig: () => holder.config.get(),
    isUnlocked: () => lockState.isUnlocked(),
    isConfigured: () => lockState.isConfigured(),
    openDashboard: focusDashboardWindow,
    openPalette: () => {
      focusDashboardWindow();
      dashboard?.send('notifications:event', {
        type: 'openPalette',
        title: '',
        body: '',
        at: clock.nowIso(),
      });
    },
    openSettings: () => {
      focusDashboardWindow();
      dashboard?.send('notifications:event', {
        type: 'openSettings',
        title: '',
        body: '',
        at: clock.nowIso(),
      });
    },
    openAccount: (id) => {
      void holder.accounts
        .get(id)
        .then((account) =>
          openAccountWindow(account, {
            windowFactory,
            registry,
            logger,
            shell,
            config,
            onOpened: (openedId) => {
              void holder.accounts.update(openedId, { lastOpenedAt: clock.nowIso() });
            },
            onNewWindow: (account) => {
              void faviconService.fetchForAccount(account);
          void adblockService.applyToAccount(account);
          browserTools.watch(account);
            },
            windowStateTracker,
            screen: screenAdapter,
          }),
        )
        .catch(() => undefined);
    },
    lock: () => {
      void lock.lock();
    },
    quit: () => {
      quitting = true;
      trayManager.destroy();
      appAdapter.quit();
    },
  });
  trayManager.start();
  appAdapter.onSecondInstance(() => {
    if (lockState.isConfigured() && !lockState.isUnlocked()) {
      showLockWindow();
      return;
    }
    createDashboard();
    dashboard?.show();
    dashboard?.focus();
  });

  const backupService = new BackupService({
    fs,
    random: createRandomSource(),
    clock,
    logger,
    paths,
    audit: auditHook,
    kdf: createArgon2idKdf(),
    getAppVersion: () => appAdapter.getVersion(),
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
    notifyBackupFailed: () => {
      void notifications.notify('backupFailed', 'Backup failed', 'The automatic backup could not be created.');
    },
  });
  backupScheduler = new AutoBackupScheduler({
    service: backupService,
    isUnlocked: () => lockState.isUnlocked(),
    getConfig: () => holder.config.get(),
    logger,
    audit: auditHook,
    notifyFailed: () => {
      void notifications.notify('backupFailed', 'Backup failed', 'The automatic backup could not be created.');
    },
  });
  const restoreService = new RestoreService({
    backup: backupService,
    fs,
    clock,
    logger,
    paths,
    random: createRandomSource(),
    audit: auditHook,
    accounts: () => holder.accounts,
    groups: () => holder.groups,
    config: () => holder.config,
    registry,
  });
  const storeKeyFor = (store: 'accounts' | 'groups' | 'config' | 'workspaces' | 'templates'): Uint8Array => {
    try {
      return keyCache.getStoreKey(STORE_KEY_LABELS[store]);
    } catch {
      throw new AppError('LOCK_APP_LOCKED');
    }
  };
  const healService = new SelfHealService({
    fs,
    random: createRandomSource(),
    clock,
    logger,
    paths,
    audit: auditHook,
    recovery,
    backup: backupService,
    descriptors: IntegrityService.descriptors(paths, clock),
    getKeyForStore: storeKeyFor,
  });
  healServiceRef = healService;
  const integrityService = new IntegrityService({
    fs,
    random: createRandomSource(),
    clock,
    logger,
    paths,
    audit: auditHook,
    backup: backupService,
    heal: healService,
    descriptors: IntegrityService.descriptors(paths, clock),
    getKeyForStore: storeKeyFor,
    getPartitionKeys: () => holder.accounts.list().then((list) => list.map((a) => a.partitionKey)),
  });
  integrityServiceRef = integrityService;
  const recoveryCenter = new RecoveryCenterService({
    heal: healService,
    backup: backupService,
    restore: restoreService,
    auditLog,
    audit: auditHook,
    fs,
    clock,
    logger,
    paths,
    registry,
    accounts: () => holder.accounts,
    groups: () => holder.groups,
    config: () => holder.config,
    workspaces: () => holder.workspaces,
    templates: () => holder.templates,
  });
  let updateServiceRef: UpdateService | null = null;
  const updateService = new UpdateService({
    updater: createUpdaterAdapter(),
    backup: backupService,
    audit: auditHook,
    logger,
    isUnlocked: () => lockState.isUnlocked(),
    getConfig: () => holder.config.get(),
    setSkippedVersions: async (versions) => {
      const updated = await holder.config.set({ skippedVersions: versions });
      config = updated;
    },
    notifyAvailable: (version) => {
      createDashboard();
      dashboard?.show();
      dashboard?.send('notifications:event', {
        type: 'updateAvailable',
        title: 'Update available',
        body: `Version ${version} is available.`,
        at: clock.nowIso(),
      });
      void notifications.notify(
        'updateAvailable',
        'Update available',
        `Version ${version} is available.`,
      );
    },
  });
  updateServiceRef = updateService;
  const diagnosticsService = new DiagnosticsService({
    app: appAdapter,
    perf,
    registry,
    recovery,
    integrity: integrityService,
    backup: backupService,
    hotkeys: hotkeyManager,
    healthScheduler,
    adblock: adblockService,
    clock,
    startedAtMs,
    electronVersion: process.versions.electron ?? '',
    nodeVersion: process.versions.node ?? '',
    getUpdateStatus: () => updateServiceRef?.getStatus().state ?? 'not-configured',
    counts: async () => ({
      accounts: (await holder.accounts.list()).length,
      groups: (await holder.groups.list()).length,
    }),
  });
  const auditExportService = new AuditExportService({
    auditLog,
    fs,
    random: createRandomSource(),
    clock,
    paths,
    kdf: createArgon2idKdf(),
    getAppVersion: () => appAdapter.getVersion(),
    getConfig: () => holder.config.get(),
  });
  const healthService = new HealthService({
    windowFactory,
    sessionPort: createSessionAdapter(),
    shell,
    logger,
    clock,
    audit: auditHook,
    getConfig: () => holder.config.get(),
    updateAccount: async (id, patch) => {
      await holder.accounts.update(id, patch);
    },
    notifyExpired: (account) => {
      void notifications.notify(
        'sessionExpired',
        'Session expired',
        `${account.label} may need to sign in again.`,
        { key: account.id, ms: 3_600_000, nowMs: clock.now().getTime() },
      );
    },
    isUnlocked: () => lockState.isUnlocked(),
  });
  healthScheduler = new HealthScheduler({
    service: healthService,
    listAccounts: () => holder.accounts.list(),
    getConfig: () => holder.config.get(),
    isUnlocked: () => lockState.isUnlocked(),
    logger,
  });
  const workspaceService = new WorkspaceService({
    store: () => holder.workspaces,
    registry,
    getAccount: (id) => holder.accounts.get(id),
    openAccount: (account) =>
      openAccountWindow(account, {
        windowFactory,
        registry,
        logger,
        shell,
        config,
        onOpened: (openedId) => {
          void holder.accounts.update(openedId, { lastOpenedAt: clock.nowIso() });
        },
        onNewWindow: (newAccount) => {
          void faviconService.fetchForAccount(newAccount);
          void adblockService.applyToAccount(newAccount);
          browserTools.watch(newAccount);
        },
        windowStateTracker,
        screen: screenAdapter,
      }),
    audit: auditHook,
    clock,
    random: createRandomSource(),
  });
  const templateService = new TemplateService({
    store: () => holder.templates,
    getAccount: (id) => holder.accounts.get(id),
    openAccount: (account) =>
      openAccountWindow(account, {
        windowFactory,
        registry,
        logger,
        shell,
        config,
        onOpened: (openedId) => {
          void holder.accounts.update(openedId, { lastOpenedAt: clock.nowIso() });
        },
        onNewWindow: (newAccount) => {
          void faviconService.fetchForAccount(newAccount);
          void adblockService.applyToAccount(newAccount);
          browserTools.watch(newAccount);
        },
        windowStateTracker,
        screen: screenAdapter,
      }),
    registry,
    screen: screenAdapter,
    audit: auditHook,
    clock,
    random: createRandomSource(),
  });
  const emailCopy = new EmailCopyService({ clipboard: createClipboardAdapter() });
  let crashStarted = false;
  const appChannels: AppChannelDeps = {
    app: appAdapter,
    paths,
    clipboard: createClipboardAdapter(),
    wipeAll: () => wipeAllData({ fs, logger, paths }),
    isUnlocked: () => lockState.isUnlocked(),
    closeAllWindows: () => {
      registry.closeAll();
      closeWindow(dashboard);
      dashboard = null;
      closeWindow(lockWindow);
      lockWindow = null;
      closeWindow(setupWindow);
      setupWindow = null;
    },
    quitAfterWipe: () => {
      quitting = true;
      trayManager.destroy();
      appAdapter.quit();
    },
    openCrashesFolder: async () => {
      await fs.mkdir(paths.crashesDir);
      await shell.openPath(paths.crashesDir);
    },
  };
  const windowStateTracker = createWindowStateTracker({
    screen: screenAdapter,
    clock,
    save: async (accountId, windowState) => {
      await holder.accounts.update(accountId, { windowState });
    },
  });
  registerIpcHandlers({
    ipc: createIpcMainAdapter(),
    app: appAdapter,
    paths,
    accounts: () => holder.accounts,
    groups: () => holder.groups,
    config: () => holder.config,
    registry,
    openAccount: (account) =>
      openAccountWindow(account, {
        windowFactory,
        registry,
        logger,
        shell,
        config,
        onOpened: (id) => {
          void holder.accounts.update(id, { lastOpenedAt: clock.nowIso() });
        },
        onNewWindow: (account) => {
          void faviconService.fetchForAccount(account);
          void adblockService.applyToAccount(account);
          browserTools.watch(account);
        },
        windowStateTracker,
        screen: screenAdapter,
      }),
    removeAccount: async (account, removePartition) => {
      await removeAccount(account, removePartition, {
        ...cleanupDeps,
        removeFromStore: (id) => holder.accounts.remove(id),
      });
      await trayManager.refresh();
    },
    clearSession: (account) => clearSession(account, cleanupDeps),
    copyEmail: (email) => emailCopy.copy(email),
    openExternal: (url) => shell.openExternal(url),
    closeWindow: (id) => closeAccountWindow(id, cleanupDeps),
    perf,
    recovery,
    startedAtMs,
    clock,
    lock,
    health: healthService,
    browserTools,
    auditLog,
    auditExport: auditExportService,
    backup: backupService,
    restore: restoreService,
    integrity: integrityService,
    diagnostics: diagnosticsService,
    updates: updateService,
    crashRecovery: {
      crashRecord,
      center: recoveryCenter,
      getAccount: (id) => holder.accounts.get(id),
      openAccount: (account) =>
        openAccountWindow(account, {
          windowFactory,
          registry,
          logger,
          shell,
          config,
          onOpened: (openedId) => {
            void holder.accounts.update(openedId, { lastOpenedAt: clock.nowIso() });
          },
          onNewWindow: (newAccount) => {
            void faviconService.fetchForAccount(newAccount);
            void adblockService.applyToAccount(newAccount);
          },
          windowStateTracker,
          screen: screenAdapter,
        }),
      registry,
    },
    workspaces: workspaceService,
    templates: templateService,
    openMany: (ids) =>
      bulkOpenAccounts(ids, {
        getAccount: (id) => holder.accounts.get(id),
        openAccount: (account) =>
          openAccountWindow(account, {
            windowFactory,
            registry,
            logger,
            shell,
            config,
            onOpened: (openedId) => {
              void holder.accounts.update(openedId, { lastOpenedAt: clock.nowIso() });
            },
            onNewWindow: (newAccount) => {
              void faviconService.fetchForAccount(newAccount);
          void adblockService.applyToAccount(newAccount);
          browserTools.watch(newAccount);
            },
            windowStateTracker,
            screen: screenAdapter,
          }),
        registry,
      }),
    appChannels,
    hotkeys: hotkeyManager,
    onAccountsChanged: () => {
      void trayManager.refresh();
    },
    onSettingsChanged: (nextConfig) => {
      config = nextConfig;
      updateService.setChannel(nextConfig.updateChannel);
      void trayManager.refresh();
    },
    // TODO(Phase 19): replace with the encrypted audit log.
    audit: auditHook,
  });

  if (appAdapter.isPackaged()) {
    Menu.setApplicationMenu(null);
  }
  const autoLock = createAutoLock({
    power: createPowerAdapter(),
    isUnlocked: () => lockState.isUnlocked(),
    lock: async () => {
      await lock.lock();
    },
    getConfig: async () => {
      const cfg = await holder.config.get();
      return { autoLockMinutes: cfg.autoLockMinutes, lockOnSleep: cfg.lockOnSleep };
    },
    onWarning: () => {
      logger.warn('app.autolock', 'idle lock in 60 seconds; unsaved input in open account windows will be lost');
      void notifications.warnAutoLock();
    },
  });
  autoLock.start();
  if (lockState.isUnlocked()) {
    healthScheduler.start();
    backupScheduler.start();
  }

  if (configuredAtBoot) {
    showLockWindow();
  } else {
    showSetupWindow();
  }
});
