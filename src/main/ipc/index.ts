import type { AccountsStore } from '../accounts/store.js';
import type { ConfigStore } from '../accounts/configStore.js';
import type { GroupStore } from '../accounts/groupStore.js';
import type { Account, Config } from '../../shared/types.js';
import type { AppPort, ClockPort, IpcMainPort } from '../platform/types.js';
import type { AppPaths } from '../system/paths.js';
import type { WindowRegistry } from '../windows/registry.js';
import type { Perf } from '../system/perf.js';
import type { RecoveryRegistry } from '../accounts/recovery.js';
import type { LockService } from '../security/lockService.js';
import type { HotkeyManager } from '../system/hotkeys.js';
import type { HealthService } from '../sessions/health.js';
import type { BrowserToolsService } from '../sessions/browserTools.js';
import type { AuditLog } from '../system/auditLog.js';
import type { AuditExportService } from '../backup/auditExport.js';
import type { WorkspaceService } from '../features/workspaces.js';
import type { TemplateService } from '../features/templates.js';
import type { BackupService } from '../backup/autoBackup.js';
import type { RestoreService } from '../backup/restore.js';
import type { IntegrityService } from '../backup/integrity.js';
import type { DiagnosticsService } from '../features/diagnostics.js';
import type { UpdateService } from '../system/updater.js';
import type { RecoveryChannelDeps } from './channels/recovery.js';
import type { BulkOpenResult } from '../../shared/types.js';
import type { AppChannelDeps } from './channels/app.js';
import { registerAccountsChannels } from './channels/accounts.js';
import { registerAppChannels } from './channels/app.js';
import { registerAuditChannels } from './channels/audit.js';
import { registerBackupChannels } from './channels/backup.js';
import { registerDiagnosticsChannels } from './channels/diagnostics.js';
import { registerGroupsChannels } from './channels/groups.js';
import { registerIntegrityChannels } from './channels/integrity.js';
import { registerLockChannels } from './channels/lock.js';
import { registerRecoveryChannels } from './channels/recovery.js';
import { registerSessionsChannels } from './channels/sessions.js';
import { registerSettingsChannels } from './channels/settings.js';
import { registerTemplatesChannels } from './channels/templates.js';
import { registerUpdateChannels } from './channels/update.js';
import { registerWorkspacesChannels } from './channels/workspaces.js';
import { mapError } from './errorMap.js';
import { createHandler, type AuditHook } from './handler.js';
import { validators } from './validators.js';

export interface IpcDependencies {
  ipc: IpcMainPort;
  app: AppPort;
  paths: AppPaths;
  accounts: () => AccountsStore;
  groups: () => GroupStore;
  config: () => ConfigStore;
  registry: WindowRegistry;
  openAccount: (account: Account) => string;
  removeAccount: (account: Account, removePartition: boolean) => Promise<void>;
  copyEmail: (email: string) => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  clearSession: (account: Account) => Promise<void>;
  closeWindow: (id: string) => Promise<void>;
  perf: Perf;
  recovery: RecoveryRegistry;
  startedAtMs: number;
  clock: ClockPort;
  lock: LockService;
  hotkeys?: HotkeyManager;
  health: HealthService;
  browserTools: BrowserToolsService;
  auditLog: AuditLog;
  auditExport: AuditExportService;
  workspaces: WorkspaceService;
  templates: TemplateService;
  backup: BackupService;
  restore: RestoreService;
  integrity: IntegrityService;
  diagnostics: DiagnosticsService;
  updates: UpdateService;
  crashRecovery: RecoveryChannelDeps;
  openMany: (ids: string[]) => Promise<BulkOpenResult>;
  appChannels: AppChannelDeps;
  onAccountsChanged?: () => void;
  onSettingsChanged?: (config: Config) => void;
  audit: AuditHook;
}

/** Register every channel once, on app ready (plan Phase 4). */
export function registerIpcHandlers(deps: IpcDependencies): void {
  const handle = createHandler({ ipc: deps.ipc, validators, errorMap: mapError });

  registerAppChannels(handle, deps.appChannels);
  registerAccountsChannels(handle, {
    accounts: deps.accounts,
    audit: deps.audit,
    openAccount: deps.openAccount,
    removeAccount: deps.removeAccount,
    copyEmail: deps.copyEmail,
    openExternal: deps.openExternal,
    ...(deps.onAccountsChanged !== undefined ? { onAccountsChanged: deps.onAccountsChanged } : {}),
    openMany: deps.openMany,
  });
  registerGroupsChannels(handle, { groups: deps.groups });
  registerSettingsChannels(handle, { config: deps.config, audit: deps.audit, ...(deps.hotkeys !== undefined ? { hotkeys: deps.hotkeys } : {}), ...(deps.onSettingsChanged !== undefined ? { onSettingsChanged: deps.onSettingsChanged } : {}) });
  registerLockChannels(handle, { lock: deps.lock });
  registerSessionsChannels(handle, {
    registry: deps.registry,
    accounts: deps.accounts,
    clearSession: deps.clearSession,
    closeWindow: deps.closeWindow,
    health: deps.health,
    browserTools: deps.browserTools,
  });
  registerAuditChannels(handle, { auditLog: deps.auditLog, auditExport: deps.auditExport });
  registerBackupChannels(handle, { backup: deps.backup, restore: deps.restore });
  registerDiagnosticsChannels(handle, { diagnostics: deps.diagnostics });
  registerIntegrityChannels(handle, { integrity: deps.integrity });
  registerTemplatesChannels(handle, { templates: deps.templates });
  registerWorkspacesChannels(handle, { workspaces: deps.workspaces });
  registerUpdateChannels(handle, { updates: deps.updates });
  registerRecoveryChannels(handle, deps.crashRecovery);
}
