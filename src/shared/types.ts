import type { ErrorCode } from './errorCodes.js';

/** Uniform IPC result envelope (plan §7.6). */
export type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { code: ErrorCode; message: string; retryable: boolean } };

export interface AppVersionInfo {
  version: string;
  electron: string;
  node: string;
}

/** Paths exposed to the UI (never secrets). */
export interface AppPathsInfo {
  dataDir: string;
  logsDir: string;
  backupsDir: string;
}

export type HealthStatus = 'unknown' | 'healthy' | 'expired' | 'error';

/** Session health snapshot (plan §7.6 sessions:status/checkNow). */
export interface SessionStatusInfo {
  healthStatus: HealthStatus;
  lastVerifiedAt: string | null;
}

/** Device-metrics spoofing profiles applied to account windows (CDP emulation). */
export type DeviceProfileId =
  | 'native'
  | 'desktop-windows'
  | 'desktop-mac'
  | 'laptop-fhd'
  | 'iphone-15'
  | 'pixel-8'
  | 'ipad-pro';

export interface DeviceProfileSpec {
  id: DeviceProfileId;
  label: string;
  /** Viewport in CSS px; null means keep the real window size. */
  width: number | null;
  height: number | null;
  deviceScaleFactor: number;
  mobile: boolean;
  touch: boolean;
  /** navigator.platform override ('' keeps the real value). */
  platform: string;
}

const NATIVE_DEVICE_PROFILE: DeviceProfileSpec = {
  id: 'native',
  label: 'Native window (no spoofing)',
  width: null,
  height: null,
  deviceScaleFactor: 1,
  mobile: false,
  touch: false,
  platform: '',
};

export const DEVICE_PROFILES: readonly DeviceProfileSpec[] = [
  NATIVE_DEVICE_PROFILE,
  {
    id: 'desktop-windows',
    label: 'Desktop · Windows 1080p',
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    mobile: false,
    touch: false,
    platform: 'Win32',
  },
  {
    id: 'desktop-mac',
    label: 'Desktop · macOS',
    width: 1728,
    height: 1117,
    deviceScaleFactor: 2,
    mobile: false,
    touch: false,
    platform: 'MacIntel',
  },
  {
    id: 'laptop-fhd',
    label: 'Laptop · 1366×768',
    width: 1366,
    height: 768,
    deviceScaleFactor: 1,
    mobile: false,
    touch: false,
    platform: 'Win32',
  },
  {
    id: 'iphone-15',
    label: 'iPhone 15',
    width: 393,
    height: 852,
    deviceScaleFactor: 3,
    mobile: true,
    touch: true,
    platform: 'iPhone',
  },
  {
    id: 'pixel-8',
    label: 'Pixel 8',
    width: 412,
    height: 915,
    deviceScaleFactor: 2.625,
    mobile: true,
    touch: true,
    platform: 'Linux armv8l',
  },
  {
    id: 'ipad-pro',
    label: 'iPad Pro 11"',
    width: 834,
    height: 1194,
    deviceScaleFactor: 2,
    mobile: true,
    touch: true,
    platform: 'iPad',
  },
];

export function isDeviceProfileId(value: unknown): value is DeviceProfileId {
  return typeof value === 'string' && DEVICE_PROFILES.some((profile) => profile.id === value);
}

export function deviceProfileSpec(id: DeviceProfileId): DeviceProfileSpec {
  return DEVICE_PROFILES.find((profile) => profile.id === id) ?? NATIVE_DEVICE_PROFILE;
}

/** One captured network request from an account window (CDP Network domain). */
export interface NetworkEntry {
  url: string;
  method: string;
  statusCode: number | null;
  resourceType: string;
  /** ISO timestamp of the request. */
  at: string;
  durationMs: number | null;
  fromCache: boolean;
  error: string | null;
}

/** Readable snapshot of the page loaded in an account window. */
export interface PageSnapshot {
  url: string;
  title: string;
  text: string;
  links: { href: string; text: string }[];
  meta: Record<string, string>;
  capturedAt: string;
}

export interface ScreenshotResult {
  path: string;
  width: number;
  height: number;
}

/** Account window geometry (plan §7.2). */
export interface WindowState {
  x: number;
  y: number;
  width: number; // >= 400
  height: number; // >= 300
  maximized: boolean;
  zoomLevel: number; // -5..+5
}

/** Account model (plan §7.1). partition = `persist:${partitionKey}`. */
export interface Account {
  id: string;
  partitionKey: string;
  label: string;
  url: string;
  group: string | null;
  tags: string[];
  notes: string | null;
  pinned: boolean;
  sortOrder: number;
  userAgent: string | null;
  adblockEnabled: boolean;
  healthCheckExempt: boolean;
  email: string | null;
  /** Optional so older stored accounts validate unchanged (treated as 'native'). */
  deviceProfile?: DeviceProfileId | null;
  windowState: WindowState | null;
  healthStatus: HealthStatus;
  lastVerifiedAt: string | null;
  lastOpenedAt: string | null;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
}

/** Mutable account fields; identity fields are immutable (plan §7.1). */
export type AccountPatch = Partial<
  Pick<
    Account,
    | 'label'
    | 'url'
    | 'group'
    | 'tags'
    | 'notes'
    | 'pinned'
    | 'userAgent'
    | 'adblockEnabled'
    | 'healthCheckExempt'
    | 'email'
    | 'deviceProfile'
    | 'windowState'
    | 'healthStatus'
    | 'lastVerifiedAt'
    | 'lastOpenedAt'
  >
>;

/** Group model (plan §7.3). */
export interface Group {
  id: string;
  label: string;
  color: string;
  sortOrder: number;
  createdAt: string;
  schemaVersion: 1;
}

/** Application settings (plan §7.8, schemaVersion 3). */
export interface Config {
  theme: 'dark' | 'light' | 'high-contrast' | 'system';
  accentColor: string;
  fontSize: 'sm' | 'md' | 'lg';
  reducedMotion: boolean;
  viewMode: 'grid' | 'list';
  sidebarCollapsed: boolean;
  autoLockMinutes: number;
  lockOnSleep: boolean;
  lockOnTray: boolean;
  closeToTray: boolean;
  launchAtLogin: boolean;
  defaultUserAgent: string | null;
  healthCheckMinutes: number;
  backupEnabled: boolean;
  backupIntervalHours: number;
  backupRetention: number;
  notificationsEnabled: boolean;
  notificationTypes: {
    sessionExpired: boolean;
    backupFailed: boolean;
    updateAvailable: boolean;
  };
  hotkeys: {
    openDashboard: string;
    openPalette: string;
  };
  telemetryEnabled: false;
  allowExternalBrowserForPopups: boolean;
  confirmLargeBulkOpen: boolean;
  updateChannel: 'latest' | 'beta';
  updateCheckHours: number;
  skippedVersions: string[];
  auditRetentionDays: number;
  auditMaxEntries: number;
  adblockGlobalEnabled: boolean;
  faviconsEnabled: boolean;
  crashDumpsEnabled: boolean;
  schemaVersion: 3;
}

/** Defaults for Config (plan §7.8). */
export function defaultConfig(): Config {
  return {
    theme: 'dark',
    accentColor: '#6c8cff',
    fontSize: 'md',
    reducedMotion: false,
    viewMode: 'grid',
    sidebarCollapsed: false,
    autoLockMinutes: 15,
    lockOnSleep: true,
    lockOnTray: false,
    closeToTray: true,
    launchAtLogin: false,
    defaultUserAgent: null,
    healthCheckMinutes: 240,
    backupEnabled: true,
    backupIntervalHours: 24,
    backupRetention: 14,
    notificationsEnabled: true,
    notificationTypes: { sessionExpired: true, backupFailed: true, updateAvailable: true },
    hotkeys: { openDashboard: 'Control+Alt+M', openPalette: 'Control+Alt+K' },
    telemetryEnabled: false,
    allowExternalBrowserForPopups: true,
    confirmLargeBulkOpen: true,
    updateChannel: 'latest',
    updateCheckHours: 6,
    skippedVersions: [],
    auditRetentionDays: 365,
    auditMaxEntries: 10000,
    adblockGlobalEnabled: false,
    faviconsEnabled: true,
    crashDumpsEnabled: false,
    schemaVersion: 3,
  };
}

/** One-way main → renderer event (plan §7.6 notifications:event). */
export interface NotificationEvent {
  type: string;
  title: string;
  body: string;
  at: string;
}

/** A saved set of open windows with geometry (plan Phase 21). */
export interface WorkspaceSlot {
  accountId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
}

export interface Workspace {
  id: string;
  label: string;
  slots: WorkspaceSlot[];
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
}

export interface WorkspaceOpenResult {
  opened: number;
  focused: number;
  skipped: number;
}

/** Reusable account set (plan Phase 22). */
export interface Template {
  id: string;
  label: string;
  accountIds: string[];
  staggerMs: number;
  createdAt: string;
  updatedAt: string;
  schemaVersion: 1;
}

export interface BulkOpenResult {
  opened: number;
  focused: number;
  skipped: number;
}

/** Audit log record (plan §7.9). Details are typed and allowlisted. */
export type AuditEventType =
  | 'app.unlock'
  | 'app.lock'
  | 'app.wipe'
  | 'app.unlockFailed'
  | 'lock.passwordChanged'
  | 'account.add'
  | 'account.update'
  | 'account.remove'
  | 'account.open'
  | 'account.sessionClear'
  | 'account.healthChange'
  | 'template.save'
  | 'template.apply'
  | 'template.remove'
  | 'accounts.bulkOpen'
  | 'workspace.save'
  | 'workspace.open'
  | 'workspace.remove'
  | 'settings.change'
  | 'backup.create'
  | 'backup.failed'
  | 'backup.restore'
  | 'backup.quarantine'
  | 'store.healed'
  | 'store.reset'
  | 'integrity.check'
  | 'crash.detected'
  | 'update.install'
  | 'audit.pruned';

export interface AuditDetail {
  code?: string;
  count?: number;
  field?:
    | 'label'
    | 'url'
    | 'group'
    | 'tags'
    | 'notes'
    | 'pinned'
    | 'email'
    | 'userAgent'
    | 'adblockEnabled'
    | 'healthCheckExempt'
    | 'healthStatus';
  reason?: 'expired' | 'error' | 'healthy' | 'manual';
  at?: string;
  source?: string;
}

export interface AuditRecord {
  seq: number;
  at: string;
  type: AuditEventType;
  subjectId: string | null;
  detail: AuditDetail;
  schemaVersion: 1;
}

export interface AuditListResult {
  entries: AuditRecord[];
  total: number;
}

export type BackupKind =
  | 'auto'
  | 'manual'
  | 'pre-restore'
  | 'pre-update'
  | 'pre-rollback'
  | 'export';

export interface BackupInfo {
  filename: string;
  kind: BackupKind;
  createdAt: string;
  size: number;
  checksum: string;
  verifiedAt: string | null;
}

export interface BackupVerifyResult {
  valid: boolean;
  reason?: string;
}

export interface CrashHistoryInfo {
  crashedLastRun: boolean;
  entries: WorkspaceSlot[];
  crashDumpCount?: number;
  crashEventCount?: number;
  latestCrashAt?: string | null;
}

export interface RecoveryRepairResult {
  events: HealEvent[];
}

export interface RecoveryResetResult {
  backup: string;
}

export interface HealEvent {
  store: string;
  source: string;
  dataLoss: boolean;
  at: string;
}

export interface IntegrityStoreStatus {
  store: string;
  status: 'ok' | 'healed' | 'corrupt' | 'missing';
}

export interface IntegrityBackupStatus {
  filename: string;
  status: 'ok' | 'corrupt';
}

export interface IntegrityPartitionStatus {
  partitionKey: string;
  orphan: boolean;
  sizeBytes: number;
}

export interface IntegrityReport {
  runAt: string | null;
  stores: IntegrityStoreStatus[];
  backups: IntegrityBackupStatus[];
  partitions: IntegrityPartitionStatus[];
  warnings: string[];
  healEvents: HealEvent[];
  dataLoss: boolean;
  sizes: {
    storesBytes: number;
    backupsBytes: number;
    partitionsBytes: number;
    totalBytes: number;
  };
}

export interface AuditVerifyResult {
  count: number;
  range: { from: string; to: string } | null;
  gaps: number[];
  duplicates: number[];
}

export interface AuditExportResult {
  path: string;
}

export interface IntegrityCleanResult {
  deleted: string[];
}

export interface UpdateStatusInfo {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'ready' | 'error';
  version: string | null;
  percent: number | null;
  error: string | null;
}

export interface BackupRestoreResult {
  restoredAccounts: number;
  renamed: string[];
}

export const AUDIT_EVENT_TYPES: readonly AuditEventType[] = [
  'app.unlock', 'app.lock', 'app.wipe', 'app.unlockFailed',
  'lock.passwordChanged',
  'account.add', 'account.update', 'account.remove', 'account.open',
  'account.sessionClear', 'account.healthChange',
  'template.save', 'template.apply', 'template.remove', 'accounts.bulkOpen',
  'workspace.save', 'workspace.open', 'workspace.remove',
  'settings.change',
  'backup.create', 'backup.failed', 'backup.restore', 'backup.quarantine',
  'store.healed', 'store.reset', 'integrity.check', 'crash.detected',
  'update.install', 'audit.pruned',
];

/** Lock status exposed to the UI (plan §7.6 lock:status). */
export interface LockStatusInfo {
  locked: boolean;
  configured: boolean;
  lastUnlockAt: string | null;
  recoveryRequired: boolean;
}

/** Full diagnostics snapshot (plan Phase 29). Redacted: counts only, never labels/IDs/keys/URLs/emails. */
export interface DiagnosticsSnapshot {
  version: string;
  electron: string;
  node: string;
  packaged: boolean;
  uptimeSeconds: number;
  memoryTotalMb: number;
  memoryByType: Record<string, number>;
  openSessions: number;
  accountsCount: number;
  groupsCount: number;
  stores: { name: string; status: string }[];
  backups: { count: number; lastCreatedAt: string | null; lastVerifiedAt: string | null };
  partitions: { count: number; orphans: number };
  hotkeys: {
    bindings: { openDashboard: string; openPalette: string } | null;
    failures: { name: string; accelerator: string; reason: string }[];
  };
  health: { lastRunAt: string | null; nextRunAt: string | null };
  update: { status: string };
  adblock: { listsCached: boolean; lastRefreshMs: number | null };
  recoveryRequired: boolean;
  warnings: string[];
}

/**
 * The typed preload surface exposed to the dashboard renderer.
 * Namespaces are added by the phase that ships them (plan §7.6); Phase 4
 * exposes app, accounts, groups, settings, and notifications.
 */
export interface Api {
  app: {
    getVersion: () => Promise<IpcResult<AppVersionInfo>>;
    getPaths: () => Promise<IpcResult<AppPathsInfo>>;
    quit: () => Promise<IpcResult<null>>;
    wipeAll: (confirm: string) => Promise<IpcResult<null>>;
    openCrashesFolder: () => Promise<IpcResult<null>>;
    copyText: (text: string) => Promise<IpcResult<null>>;
  };
  accounts: {
    list: () => Promise<IpcResult<Account[]>>;
    get: (id: string) => Promise<IpcResult<Account>>;
    add: (input: {
      id?: string;
      label: string;
      url: string;
      group?: string | null;
    }) => Promise<IpcResult<Account>>;
    update: (id: string, patch: AccountPatch) => Promise<IpcResult<Account>>;
    open: (id: string) => Promise<IpcResult<{ windowId: string }>>;
    copyEmail: (id: string) => Promise<IpcResult<null>>;
    openExternal: (id: string) => Promise<IpcResult<null>>;
    openMany: (ids: string[]) => Promise<IpcResult<BulkOpenResult>>;
    remove: (id: string, removePartition?: boolean) => Promise<IpcResult<null>>;
    reorder: (ids: string[]) => Promise<IpcResult<null>>;
  };
  lock: {
    status: () => Promise<IpcResult<LockStatusInfo>>;
    setup: (password: string) => Promise<IpcResult<null>>;
    unlock: (password: string) => Promise<IpcResult<null>>;
    lock: () => Promise<IpcResult<null>>;
    changePassword: (oldPassword: string, newPassword: string) => Promise<IpcResult<null>>;
  };
  sessions: {
    status: (id: string) => Promise<IpcResult<SessionStatusInfo>>;
    checkNow: (id: string) => Promise<IpcResult<SessionStatusInfo>>;
    listOpen: () => Promise<IpcResult<string[]>>;
    clear: (id: string) => Promise<IpcResult<null>>;
    closeWindow: (id: string) => Promise<IpcResult<null>>;
    screenshot: (id: string) => Promise<IpcResult<ScreenshotResult>>;
    extract: (id: string) => Promise<IpcResult<PageSnapshot>>;
    networkLog: (id: string, limit?: number) => Promise<IpcResult<NetworkEntry[]>>;
    networkClear: (id: string) => Promise<IpcResult<null>>;
  };
  groups: {
    list: () => Promise<IpcResult<Group[]>>;
    add: (input: { id: string; label: string; color: string }) => Promise<IpcResult<Group>>;
    update: (
      id: string,
      patch: { label?: string; color?: string },
    ) => Promise<IpcResult<Group>>;
    remove: (id: string) => Promise<IpcResult<null>>;
  };
  settings: {
    get: () => Promise<IpcResult<Config>>;
    set: (patch: Partial<Config>) => Promise<IpcResult<Config>>;
    reset: () => Promise<IpcResult<Config>>;
  };
  workspaces: {
    list: () => Promise<IpcResult<Workspace[]>>;
    save: (label: string) => Promise<IpcResult<Workspace>>;
    open: (id: string) => Promise<IpcResult<WorkspaceOpenResult>>;
    update: (id: string, patch: { label?: string; slots?: Workspace['slots'] }) => Promise<IpcResult<Workspace>>;
    remove: (id: string) => Promise<IpcResult<null>>;
  };
  templates: {
    list: () => Promise<IpcResult<Template[]>>;
    add: (input: { label: string; accountIds: string[]; staggerMs?: number }) => Promise<IpcResult<Template>>;
    remove: (id: string) => Promise<IpcResult<null>>;
    apply: (id: string) => Promise<IpcResult<BulkOpenResult>>;
  };
  backup: {
    list: () => Promise<IpcResult<BackupInfo[]>>;
    create: (input: { kind: 'auto' | 'manual'; password?: string }) => Promise<IpcResult<BackupInfo>>;
    verify: (input: { filename: string; password?: string }) => Promise<IpcResult<BackupVerifyResult>>;
    restore: (input: { filename: string; mode: 'merge' | 'replace'; password?: string }) => Promise<IpcResult<BackupRestoreResult>>;
    delete: (filename: string) => Promise<IpcResult<null>>;
  };
  recovery: {
    crashHistory: () => Promise<IpcResult<CrashHistoryInfo>>;
    reopenLastSession: (input: { ids?: string[]; ignore?: boolean }) => Promise<IpcResult<WorkspaceOpenResult>>;
    rollback: (input: { filename: string; password?: string }) => Promise<IpcResult<BackupRestoreResult>>;
    repairStore: (store: string) => Promise<IpcResult<RecoveryRepairResult>>;
    resetStore: (store: string, confirm: string) => Promise<IpcResult<RecoveryResetResult>>;
  };
  integrity: {
    run: () => Promise<IpcResult<IntegrityReport>>;
    report: () => Promise<IpcResult<IntegrityReport>>;
    cleanOrphans: () => Promise<IpcResult<IntegrityCleanResult>>;
    dismissHealReport: () => Promise<IpcResult<null>>;
  };
  update: {
    status: () => Promise<IpcResult<UpdateStatusInfo>>;
    check: () => Promise<IpcResult<UpdateStatusInfo>>;
    install: () => Promise<IpcResult<UpdateStatusInfo>>;
    skipVersion: (version: string) => Promise<IpcResult<UpdateStatusInfo>>;
  };
  diagnostics: {
    snapshot: () => Promise<IpcResult<DiagnosticsSnapshot>>;
  };
  audit: {
    list: (query: {
      range?: 'today' | '7d' | '30d' | 'all';
      types?: string[];
      subjectId?: string | null;
      page?: number;
    }) => Promise<IpcResult<AuditListResult>>;
    export: (input: { password?: string; format: 'encrypted' | 'json' }) => Promise<IpcResult<AuditExportResult>>;
    verify: () => Promise<IpcResult<AuditVerifyResult>>;
  };
  notifications: {
    /** Subscribe to main → renderer events; returns an unsubscribe function. */
    on: (cb: (event: NotificationEvent) => void) => () => void;
  };
}
