import type {
  Account,
  AccountPatch,
  AppPathsInfo,
  AppVersionInfo,
  Config,
  DiagnosticsSnapshot,
  Group,
  LockStatusInfo,
  AuditExportResult,
  AuditListResult,
  AuditVerifyResult,
  NotificationEvent,
  BulkOpenResult,
  BackupInfo,
  IntegrityCleanResult,
  IntegrityReport,
  BackupRestoreResult,
  BackupVerifyResult,
  CrashHistoryInfo,
  NetworkEntry,
  PageSnapshot,
  RecoveryRepairResult,
  RecoveryResetResult,
  ScreenshotResult,
  SessionStatusInfo,
  Template,
  UpdateStatusInfo,
  Workspace,
  WorkspaceOpenResult,
} from './types.js';

/**
 * IPC channel contract (plan §7.6). Single source for channel names;
 * RequestMap/ResponseMap are the compile-time payload contract validated
 * in main by ipc/validators.ts.
 */
export const CHANNELS = {
  app: {
    getVersion: 'app:getVersion',
    getPaths: 'app:getPaths',
    quit: 'app:quit',
    wipeAll: 'app:wipeAll',
    openCrashesFolder: 'app:openCrashesFolder',
    copyText: 'app:copyText',
  },
  lock: {
    status: 'lock:status',
    setup: 'lock:setup',
    unlock: 'lock:unlock',
    lock: 'lock:lock',
    changePassword: 'lock:changePassword',
  },
  accounts: {
    list: 'accounts:list',
    get: 'accounts:get',
    add: 'accounts:add',
    update: 'accounts:update',
    remove: 'accounts:remove',
    reorder: 'accounts:reorder',
    copyEmail: 'accounts:copyEmail',
    open: 'accounts:open',
    openExternal: 'accounts:openExternal',
    openMany: 'accounts:openMany',
  },
  groups: {
    list: 'groups:list',
    add: 'groups:add',
    update: 'groups:update',
    remove: 'groups:remove',
  },
  sessions: {
    status: 'sessions:status',
    checkNow: 'sessions:checkNow',
    clear: 'sessions:clear',
    listOpen: 'sessions:listOpen',
    closeWindow: 'sessions:closeWindow',
    screenshot: 'sessions:screenshot',
    extract: 'sessions:extract',
    networkLog: 'sessions:networkLog',
    networkClear: 'sessions:networkClear',
  },
  settings: {
    get: 'settings:get',
    set: 'settings:set',
    reset: 'settings:reset',
  },
  audit: {
    list: 'audit:list',
    export: 'audit:export',
    verify: 'audit:verify',
  },
  backup: {
    list: 'backup:list',
    create: 'backup:create',
    verify: 'backup:verify',
    restore: 'backup:restore',
    delete: 'backup:delete',
  },
  diagnostics: {
    snapshot: 'diagnostics:snapshot',
  },
  integrity: {
    run: 'integrity:run',
    cleanOrphans: 'integrity:cleanOrphans',
    report: 'integrity:report',
    dismissHealReport: 'integrity:dismissHealReport',
  },
  templates: {
    list: 'templates:list',
    add: 'templates:add',
    update: 'templates:update',
    remove: 'templates:remove',
    apply: 'templates:apply',
  },
  workspaces: {
    list: 'workspaces:list',
    save: 'workspaces:save',
    open: 'workspaces:open',
    update: 'workspaces:update',
    remove: 'workspaces:remove',
  },
  update: {
    status: 'update:status',
    check: 'update:check',
    install: 'update:install',
    skipVersion: 'update:skipVersion',
  },
  recovery: {
    crashHistory: 'recovery:crashHistory',
    reopenLastSession: 'recovery:reopenLastSession',
    rollback: 'recovery:rollback',
    repairStore: 'recovery:repairStore',
    resetStore: 'recovery:resetStore',
  },
  notifications: {
    /** main → renderer, one-way. */
    event: 'notifications:event',
  },
} as const;

/**
 * Placeholder request/response for channels whose models arrive with their
 * phase. TODO(Phases 6–33): replace with the real model in the shipping phase.
 */
export type StubRequest = Record<string, unknown>;
export type StubResponse = null;

export interface RequestMap {
  // app
  'app:getVersion': Record<string, never>;
  'app:getPaths': Record<string, never>;
  'app:quit': Record<string, never>;
  'app:wipeAll': { confirm: string };
  'app:openCrashesFolder': Record<string, never>;
  'app:copyText': { text: string };
  // lock
  'lock:status': Record<string, never>;
  'lock:setup': { password: string };
  'lock:unlock': { password: string };
  'lock:lock': Record<string, never>;
  'lock:changePassword': { oldPassword: string; newPassword: string };
  // accounts
  'accounts:list': Record<string, never>;
  'accounts:get': { id: string };
  'accounts:add': { id?: string; label: string; url: string; group?: string | null };
  'accounts:update': { id: string; patch: AccountPatch };
  'accounts:remove': { id: string; removePartition?: boolean };
  'accounts:reorder': { ids: string[] };
  'accounts:open': { id: string };
  'accounts:copyEmail': { id: string };
  'accounts:openExternal': { id: string };
  'accounts:openMany': { ids: string[] };
  // groups
  'groups:list': Record<string, never>;
  'groups:add': { id: string; label: string; color: string };
  'groups:update': { id: string; patch: { label?: string; color?: string } };
  'groups:remove': { id: string };
  // sessions
  'sessions:status': { id: string };
  'sessions:checkNow': { id: string };
  'sessions:clear': { id: string };
  'sessions:listOpen': Record<string, never>;
  'sessions:closeWindow': { id: string };
  'sessions:screenshot': { id: string };
  'sessions:extract': { id: string };
  'sessions:networkLog': { id: string; limit?: number };
  'sessions:networkClear': { id: string };
  // settings
  'settings:get': Record<string, never>;
  'settings:set': { patch: Partial<Config> };
  'settings:reset': Record<string, never>;
  // audit
  'audit:list': { range?: 'today' | '7d' | '30d' | 'all'; types?: string[]; subjectId?: string | null; page?: number };
  'audit:export': { password?: string; format: 'encrypted' | 'json' };
  'audit:verify': Record<string, never>;
  // backup
  'backup:list': Record<string, never>;
  'backup:create': { kind: 'auto' | 'manual'; password?: string };
  'backup:verify': { filename: string; password?: string };
  'backup:restore': { filename: string; mode: 'merge' | 'replace'; password?: string };
  'backup:delete': { filename: string };
  // diagnostics
  'diagnostics:snapshot': StubRequest;
  // integrity
  'integrity:run': Record<string, never>;
  'integrity:cleanOrphans': Record<string, never>;
  'integrity:report': Record<string, never>;
  'integrity:dismissHealReport': Record<string, never>;
  // templates
  'templates:list': Record<string, never>;
  'templates:add': { label: string; accountIds: string[]; staggerMs?: number };
  'templates:update': { id: string; patch: { label?: string; accountIds?: string[]; staggerMs?: number } };
  'templates:remove': { id: string };
  'templates:apply': { id: string };
  // workspaces
  'workspaces:list': Record<string, never>;
  'workspaces:save': { label: string };
  'workspaces:open': { id: string };
  'workspaces:update': { id: string; patch: { label?: string; slots?: Workspace['slots'] } };
  'workspaces:remove': { id: string };
  // update
  'update:status': Record<string, never>;
  'update:check': Record<string, never>;
  'update:install': Record<string, never>;
  'update:skipVersion': { version: string };
  // recovery
  'recovery:crashHistory': Record<string, never>;
  'recovery:reopenLastSession': { ids?: string[]; ignore?: boolean };
  'recovery:rollback': { filename: string; password?: string };
  'recovery:repairStore': { store: string };
  'recovery:resetStore': { store: string; confirm: string };
}

export interface ResponseMap {
  // app
  'app:getVersion': AppVersionInfo;
  'app:getPaths': AppPathsInfo;
  'app:quit': null;
  'app:wipeAll': StubResponse;
  'app:openCrashesFolder': StubResponse;
  'app:copyText': null;
  // lock
  'lock:status': LockStatusInfo;
  'lock:setup': StubResponse;
  'lock:unlock': StubResponse;
  'lock:lock': StubResponse;
  'lock:changePassword': StubResponse;
  // accounts
  'accounts:list': Account[];
  'accounts:get': Account;
  'accounts:add': Account;
  'accounts:update': Account;
  'accounts:remove': null;
  'accounts:reorder': null;
  'accounts:open': { windowId: string };
  'accounts:copyEmail': StubResponse;
  'accounts:openExternal': StubResponse;
  'accounts:openMany': BulkOpenResult;
  // groups
  'groups:list': Group[];
  'groups:add': Group;
  'groups:update': Group;
  'groups:remove': null;
  // sessions
  'sessions:status': SessionStatusInfo;
  'sessions:checkNow': SessionStatusInfo;
  'sessions:clear': StubResponse;
  'sessions:listOpen': string[];
  'sessions:closeWindow': StubResponse;
  'sessions:screenshot': ScreenshotResult;
  'sessions:extract': PageSnapshot;
  'sessions:networkLog': NetworkEntry[];
  'sessions:networkClear': null;
  // settings
  'settings:get': Config;
  'settings:set': Config;
  'settings:reset': Config;
  // audit
  'audit:list': AuditListResult;
  'audit:export': AuditExportResult;
  'audit:verify': AuditVerifyResult;
  // backup
  'backup:list': BackupInfo[];
  'backup:create': BackupInfo;
  'backup:verify': BackupVerifyResult;
  'backup:restore': BackupRestoreResult;
  'backup:delete': StubResponse;
  // diagnostics
  'diagnostics:snapshot': DiagnosticsSnapshot;
  // integrity
  'integrity:run': IntegrityReport;
  'integrity:cleanOrphans': IntegrityCleanResult;
  'integrity:report': IntegrityReport;
  'integrity:dismissHealReport': StubResponse;
  // templates
  'templates:list': Template[];
  'templates:add': Template;
  'templates:update': Template;
  'templates:remove': StubResponse;
  'templates:apply': BulkOpenResult;
  // workspaces
  'workspaces:list': Workspace[];
  'workspaces:save': Workspace;
  'workspaces:open': WorkspaceOpenResult;
  'workspaces:update': Workspace;
  'workspaces:remove': StubResponse;
  // update
  'update:status': UpdateStatusInfo;
  'update:check': UpdateStatusInfo;
  'update:install': UpdateStatusInfo;
  'update:skipVersion': UpdateStatusInfo;
  // recovery
  'recovery:crashHistory': CrashHistoryInfo;
  'recovery:reopenLastSession': WorkspaceOpenResult;
  'recovery:rollback': BackupRestoreResult;
  'recovery:repairStore': RecoveryRepairResult;
  'recovery:resetStore': RecoveryResetResult;
}

/** Every channel id, as a union of string literals. */
export type ChannelId = keyof RequestMap;

export type RequestOf<C extends ChannelId> = RequestMap[C];
export type ResponseOf<C extends ChannelId> = ResponseMap[C];

/** One-way main → renderer event payload (plan §7.6). */
export type NotificationPayload = NotificationEvent;
