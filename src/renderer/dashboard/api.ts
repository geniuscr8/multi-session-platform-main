import type { ErrorCode } from '../../shared/errorCodes.js';
import type { Account, AccountPatch, AuditExportResult, AuditListResult, AuditVerifyResult, BackupInfo, BackupRestoreResult, BackupVerifyResult, BulkOpenResult, Config, CrashHistoryInfo, DiagnosticsSnapshot, Group, IntegrityCleanResult, IntegrityReport, IpcResult, NetworkEntry, PageSnapshot, ScreenshotResult, UpdateStatusInfo, RecoveryRepairResult, RecoveryResetResult, Template, Workspace, WorkspaceOpenResult } from '../../shared/types.js';

/** Typed error thrown by the renderer API wrapper on `ok: false`. */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Unwrap an IpcResult, throwing ApiError on failure (plan Phase 5). */
export async function unwrap<T>(promise: Promise<IpcResult<T>>): Promise<T> {
  const result = await promise;
  if (!result.ok) throw new ApiError(result.error.code, result.error.message);
  return result.data;
}

/** Renderer-facing API: plain promises, typed errors, no IpcResult leakage. */
export const api = {
  app: {
    wipeAll: (confirm: string): Promise<null> => unwrap(window.api.app.wipeAll(confirm)),
    openCrashesFolder: (): Promise<null> => unwrap(window.api.app.openCrashesFolder()),
    copyText: (text: string): Promise<null> => unwrap(window.api.app.copyText(text)),
  },
  accounts: {
    list: (): Promise<Account[]> => unwrap(window.api.accounts.list()),
    open: (id: string): Promise<{ windowId: string }> => unwrap(window.api.accounts.open(id)),
    update: (id: string, patch: AccountPatch): Promise<Account> =>
      unwrap(window.api.accounts.update(id, patch)),
    copyEmail: (id: string): Promise<null> => unwrap(window.api.accounts.copyEmail(id)),
    openExternal: (id: string): Promise<null> => unwrap(window.api.accounts.openExternal(id)),
    openMany: (ids: string[]): Promise<BulkOpenResult> => unwrap(window.api.accounts.openMany(ids)),
    add: (input: { label: string; url: string; id?: string }): Promise<Account> =>
      unwrap(window.api.accounts.add(input)),
    remove: (id: string, removePartition?: boolean): Promise<null> =>
      unwrap(window.api.accounts.remove(id, removePartition)),
    reorder: (ids: string[]): Promise<null> => unwrap(window.api.accounts.reorder(ids)),
  },
  sessions: {
    status: (id: string) => unwrap(window.api.sessions.status(id)),
    checkNow: (id: string) => unwrap(window.api.sessions.checkNow(id)),
    listOpen: (): Promise<string[]> => unwrap(window.api.sessions.listOpen()),
    clear: (id: string): Promise<null> => unwrap(window.api.sessions.clear(id)),
    closeWindow: (id: string): Promise<null> => unwrap(window.api.sessions.closeWindow(id)),
    screenshot: (id: string): Promise<ScreenshotResult> => unwrap(window.api.sessions.screenshot(id)),
    extract: (id: string): Promise<PageSnapshot> => unwrap(window.api.sessions.extract(id)),
    networkLog: (id: string, limit?: number): Promise<NetworkEntry[]> =>
      unwrap(window.api.sessions.networkLog(id, limit)),
    networkClear: (id: string): Promise<null> => unwrap(window.api.sessions.networkClear(id)),
  },
  groups: {
    list: (): Promise<Group[]> => unwrap(window.api.groups.list()),
    add: (input: { id: string; label: string; color: string }): Promise<Group> =>
      unwrap(window.api.groups.add(input)),
    update: (id: string, patch: { label?: string; color?: string }): Promise<Group> =>
      unwrap(window.api.groups.update(id, patch)),
    remove: (id: string): Promise<null> => unwrap(window.api.groups.remove(id)),
  },
  lock: {
    status: () => unwrap(window.api.lock.status()),
    lock: (): Promise<null> => unwrap(window.api.lock.lock()),
  },
  workspaces: {
    list: (): Promise<Workspace[]> => unwrap(window.api.workspaces.list()),
    save: (label: string): Promise<Workspace> => unwrap(window.api.workspaces.save(label)),
    open: (id: string): Promise<WorkspaceOpenResult> => unwrap(window.api.workspaces.open(id)),
    update: (id: string, patch: { label?: string; slots?: Workspace['slots'] }): Promise<Workspace> =>
      unwrap(window.api.workspaces.update(id, patch)),
    remove: (id: string): Promise<null> => unwrap(window.api.workspaces.remove(id)),
  },
  templates: {
    list: (): Promise<Template[]> => unwrap(window.api.templates.list()),
    add: (input: { label: string; accountIds: string[]; staggerMs?: number }): Promise<Template> =>
      unwrap(window.api.templates.add(input)),
    remove: (id: string): Promise<null> => unwrap(window.api.templates.remove(id)),
    apply: (id: string): Promise<BulkOpenResult> => unwrap(window.api.templates.apply(id)),
  },
  backup: {
    list: (): Promise<BackupInfo[]> => unwrap(window.api.backup.list()),
    create: (input: { kind: 'auto' | 'manual'; password?: string }): Promise<BackupInfo> =>
      unwrap(window.api.backup.create(input)),
    verify: (input: { filename: string; password?: string }): Promise<BackupVerifyResult> =>
      unwrap(window.api.backup.verify(input)),
    restore: (input: { filename: string; mode: 'merge' | 'replace'; password?: string }): Promise<BackupRestoreResult> =>
      unwrap(window.api.backup.restore(input)),
    delete: (filename: string): Promise<null> => unwrap(window.api.backup.delete(filename)),
  },
  recovery: {
    crashHistory: (): Promise<CrashHistoryInfo> => unwrap(window.api.recovery.crashHistory()),
    reopenLastSession: (input: { ids?: string[]; ignore?: boolean }): Promise<WorkspaceOpenResult> =>
      unwrap(window.api.recovery.reopenLastSession(input)),
    rollback: (input: { filename: string; password?: string }): Promise<BackupRestoreResult> =>
      unwrap(window.api.recovery.rollback(input)),
    repairStore: (store: string): Promise<RecoveryRepairResult> =>
      unwrap(window.api.recovery.repairStore(store)),
    resetStore: (store: string, confirm: string): Promise<RecoveryResetResult> =>
      unwrap(window.api.recovery.resetStore(store, confirm)),
  },
  integrity: {
    run: (): Promise<IntegrityReport> => unwrap(window.api.integrity.run()),
    report: (): Promise<IntegrityReport> => unwrap(window.api.integrity.report()),
    cleanOrphans: (): Promise<IntegrityCleanResult> => unwrap(window.api.integrity.cleanOrphans()),
    dismissHealReport: (): Promise<null> => unwrap(window.api.integrity.dismissHealReport()),
  },
  update: {
    status: (): Promise<UpdateStatusInfo> => unwrap(window.api.update.status()),
    check: (): Promise<UpdateStatusInfo> => unwrap(window.api.update.check()),
    install: (): Promise<UpdateStatusInfo> => unwrap(window.api.update.install()),
    skipVersion: (version: string): Promise<UpdateStatusInfo> => unwrap(window.api.update.skipVersion(version)),
  },
  diagnostics: {
    snapshot: (): Promise<DiagnosticsSnapshot> => unwrap(window.api.diagnostics.snapshot()),
  },
  audit: {
    list: (query: { range?: 'today' | '7d' | '30d' | 'all'; types?: string[]; subjectId?: string | null; page?: number }): Promise<AuditListResult> =>
      unwrap(window.api.audit.list(query)),
    export: (input: { password?: string; format: 'encrypted' | 'json' }): Promise<AuditExportResult> =>
      unwrap(window.api.audit.export(input)),
    verify: (): Promise<AuditVerifyResult> => unwrap(window.api.audit.verify()),
  },
  settings: {
    get: (): Promise<Config> => unwrap(window.api.settings.get()),
    set: (patch: Partial<Config>): Promise<Config> => unwrap(window.api.settings.set(patch)),
    reset: (): Promise<Config> => unwrap(window.api.settings.reset()),
  },
};
