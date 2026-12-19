import type { ErrorCode } from '../../shared/errorCodes.js';
import type {
  Account,
  Config,
  Group,
  HealthStatus,
  WindowState,
} from '../../shared/types.js';
import { isDeviceProfileId } from '../../shared/types.js';
import { isValidPartitionKey, validateAccountId } from '../sessions/partitions.js';

/**
 * Validators for persisted models (plan §7.1–7.8). Each returns a typed
 * error code from the single source, `shared/errorCodes.ts`.
 */
export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: ErrorCode };

type Rec = Record<string, unknown>;

export function isRecord(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isStr(value: unknown, min: number, max: number): value is string {
  return typeof value === 'string' && value.length >= min && value.length <= max;
}

function isBool(value: unknown): value is boolean {
  return typeof value === 'boolean';
}

function isInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value);
}

function isIsoDate(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !Number.isNaN(Date.parse(value));
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const HEALTH_STATUSES: ReadonlySet<HealthStatus> = new Set([
  'unknown',
  'healthy',
  'expired',
  'error',
]);

/** Prepend https:// when no scheme, then require http(s) with a host. */
export function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.hostname.length === 0) return null;
    return withScheme;
  } catch {
    return null;
  }
}

export function isValidUserAgent(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.length < 1 || value.length > 512) return false;
  if (!value.startsWith('Mozilla/')) return false;
  for (const ch of value) {
    const code = ch.codePointAt(0) ?? 0;
    if (code < 0x20 || code > 0x7e) return false;
  }
  return true;
}

export function isValidEmail(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  if (value.length < 3 || value.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function validateWindowState(value: unknown): ValidationResult<WindowState> {
  if (!isRecord(value)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  const { x, y, width, height, maximized, zoomLevel } = value;
  if (typeof x !== 'number' || !Number.isFinite(x)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (typeof y !== 'number' || !Number.isFinite(y)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (!isInt(width) || width < 400) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (!isInt(height) || height < 300) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (!isBool(maximized)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (typeof zoomLevel !== 'number' || !Number.isFinite(zoomLevel) || zoomLevel < -5 || zoomLevel > 5) {
    return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  }
  return { ok: true, value: { x, y, width, height, maximized, zoomLevel } };
}

export function validateAccount(value: unknown): ValidationResult<Account> {
  if (!isRecord(value)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  const {
    id,
    partitionKey,
    label,
    url,
    group,
    tags,
    notes,
    pinned,
    sortOrder,
    userAgent,
    adblockEnabled,
    healthCheckExempt,
    email,
    deviceProfile,
    windowState,
    healthStatus,
    lastVerifiedAt,
    lastOpenedAt,
    createdAt,
    updatedAt,
    schemaVersion,
  } = value;

  if (typeof id !== 'string') return { ok: false, code: 'ACCOUNT_ID_INVALID' };
  const idCheck = validateAccountId(id);
  if (!idCheck.ok) return idCheck;

  if (typeof partitionKey !== 'string' || !isValidPartitionKey(partitionKey)) {
    return { ok: false, code: 'STORE_CORRUPT' };
  }
  if (!isStr(label, 1, 80)) return { ok: false, code: 'ACCOUNT_LABEL_INVALID' };
  if (typeof url !== 'string' || normalizeUrl(url) === null) {
    return { ok: false, code: 'ACCOUNT_URL_INVALID' };
  }
  if (group !== null && !isStr(group, 1, 40)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (!Array.isArray(tags) || tags.length > 20) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  const validTags: string[] = [];
  for (const tag of tags as unknown[]) {
    if (!isStr(tag, 1, 32)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
    validTags.push(tag);
  }
  if (notes !== null && !isStr(notes, 0, 2000)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (!isBool(pinned)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (!isInt(sortOrder) || sortOrder < 0) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (userAgent !== null && !isValidUserAgent(userAgent)) {
    return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  }
  if (!isBool(adblockEnabled)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (!isBool(healthCheckExempt)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (email !== null && !isValidEmail(email)) return { ok: false, code: 'ACCOUNT_EMAIL_INVALID' };
  if (deviceProfile !== undefined && deviceProfile !== null && !isDeviceProfileId(deviceProfile)) {
    return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  }
  if (windowState !== null) {
    const ws = validateWindowState(windowState);
    if (!ws.ok) return ws;
  }
  if (typeof healthStatus !== 'string' || !HEALTH_STATUSES.has(healthStatus as HealthStatus)) {
    return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  }
  if (lastVerifiedAt !== null && !isIsoDate(lastVerifiedAt)) {
    return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  }
  if (lastOpenedAt !== null && !isIsoDate(lastOpenedAt)) {
    return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  }
  if (!isIsoDate(createdAt) || !isIsoDate(updatedAt)) {
    return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  }
  if (schemaVersion !== 1) return { ok: false, code: 'STORE_VERSION_UNSUPPORTED' };

  return {
    ok: true,
    value: {
      id,
      partitionKey,
      label,
      url,
      group,
      tags: validTags,
      notes,
      pinned,
      sortOrder,
      userAgent,
      adblockEnabled,
      healthCheckExempt,
      email,
      deviceProfile: deviceProfile ?? null,
      windowState: windowState as WindowState | null,
      healthStatus: healthStatus as HealthStatus,
      lastVerifiedAt,
      lastOpenedAt,
      createdAt,
      updatedAt,
      schemaVersion: 1,
    },
  };
}

export function validateAccountList(value: unknown): ValidationResult<Account[]> {
  if (!Array.isArray(value)) return { ok: false, code: 'STORE_CORRUPT' };
  const accounts: Account[] = [];
  const ids = new Set<string>();
  const keys = new Set<string>();
  for (const item of value) {
    const parsed = validateAccount(item);
    if (!parsed.ok) return parsed;
    if (ids.has(parsed.value.id) || keys.has(parsed.value.partitionKey)) {
      return { ok: false, code: 'STORE_CORRUPT' };
    }
    ids.add(parsed.value.id);
    keys.add(parsed.value.partitionKey);
    accounts.push(parsed.value);
  }
  return { ok: true, value: accounts };
}

export function validateGroup(value: unknown): ValidationResult<Group> {
  if (!isRecord(value)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  const { id, label, color, sortOrder, createdAt, schemaVersion } = value;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,31}$/.test(id)) {
    return { ok: false, code: 'GROUP_ID_INVALID' };
  }
  if (!isStr(label, 1, 40)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (typeof color !== 'string' || !HEX_COLOR.test(color)) {
    return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  }
  if (!isInt(sortOrder) || sortOrder < 0) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (!isIsoDate(createdAt)) return { ok: false, code: 'IPC_PAYLOAD_INVALID' };
  if (schemaVersion !== 1) return { ok: false, code: 'STORE_VERSION_UNSUPPORTED' };
  return { ok: true, value: { id, label, color, sortOrder, createdAt, schemaVersion: 1 } };
}

export function validateGroupList(value: unknown): ValidationResult<Group[]> {
  if (!Array.isArray(value)) return { ok: false, code: 'STORE_CORRUPT' };
  const groups: Group[] = [];
  const ids = new Set<string>();
  for (const item of value) {
    const parsed = validateGroup(item);
    if (!parsed.ok) return parsed;
    if (ids.has(parsed.value.id)) return { ok: false, code: 'STORE_CORRUPT' };
    ids.add(parsed.value.id);
    groups.push(parsed.value);
  }
  return { ok: true, value: groups };
}

export function validateConfig(value: unknown): ValidationResult<Config> {
  if (!isRecord(value)) return { ok: false, code: 'CONFIG_VALUE_INVALID' };
  const bad = (): ValidationResult<Config> => ({ ok: false, code: 'CONFIG_VALUE_INVALID' });

  const theme = value['theme'];
  if (theme !== 'dark' && theme !== 'light' && theme !== 'high-contrast' && theme !== 'system') {
    return bad();
  }
  const accentColor = value['accentColor'];
  if (typeof accentColor !== 'string' || !HEX_COLOR.test(accentColor)) return bad();
  const fontSize = value['fontSize'];
  if (fontSize !== 'sm' && fontSize !== 'md' && fontSize !== 'lg') return bad();
  const reducedMotion = value['reducedMotion'];
  if (!isBool(reducedMotion)) return bad();
  const viewMode = value['viewMode'];
  if (viewMode !== 'grid' && viewMode !== 'list') return bad();
  const sidebarCollapsed = value['sidebarCollapsed'];
  if (!isBool(sidebarCollapsed)) return bad();
  const autoLockMinutes = value['autoLockMinutes'];
  if (!isInt(autoLockMinutes) || (autoLockMinutes !== 0 && (autoLockMinutes < 1 || autoLockMinutes > 240))) {
    return bad();
  }
  const lockOnSleep = value['lockOnSleep'];
  const lockOnTray = value['lockOnTray'];
  const closeToTray = value['closeToTray'];
  const launchAtLogin = value['launchAtLogin'];
  if (!isBool(lockOnSleep) || !isBool(lockOnTray) || !isBool(closeToTray) || !isBool(launchAtLogin)) {
    return bad();
  }
  const defaultUserAgent = value['defaultUserAgent'];
  if (defaultUserAgent !== null && !isValidUserAgent(defaultUserAgent)) return bad();
  const healthCheckMinutes = value['healthCheckMinutes'];
  if (!isInt(healthCheckMinutes) || (healthCheckMinutes !== 0 && (healthCheckMinutes < 30 || healthCheckMinutes > 1440))) {
    return bad();
  }
  const backupEnabled = value['backupEnabled'];
  if (!isBool(backupEnabled)) return bad();
  const backupIntervalHours = value['backupIntervalHours'];
  if (!isInt(backupIntervalHours) || backupIntervalHours < 1 || backupIntervalHours > 168) return bad();
  const backupRetention = value['backupRetention'];
  if (!isInt(backupRetention) || backupRetention < 1 || backupRetention > 365) return bad();
  const notificationsEnabled = value['notificationsEnabled'];
  if (!isBool(notificationsEnabled)) return bad();
  const notificationTypes = value['notificationTypes'];
  if (
    !isRecord(notificationTypes) ||
    !isBool(notificationTypes['sessionExpired']) ||
    !isBool(notificationTypes['backupFailed']) ||
    !isBool(notificationTypes['updateAvailable'])
  ) {
    return bad();
  }
  const hotkeys = value['hotkeys'];
  if (
    !isRecord(hotkeys) ||
    !isStr(hotkeys['openDashboard'], 1, 64) ||
    !isStr(hotkeys['openPalette'], 1, 64)
  ) {
    return bad();
  }
  if (value['telemetryEnabled'] !== false) return bad();
  const allowExternalBrowserForPopups = value['allowExternalBrowserForPopups'];
  if (!isBool(allowExternalBrowserForPopups)) return bad();
  const confirmLargeBulkOpen = value['confirmLargeBulkOpen'];
  if (!isBool(confirmLargeBulkOpen)) return bad();
  const updateChannel = value['updateChannel'];
  if (updateChannel !== 'latest' && updateChannel !== 'beta') return bad();
  const updateCheckHours = value['updateCheckHours'];
  if (!isInt(updateCheckHours) || updateCheckHours < 1 || updateCheckHours > 168) return bad();
  const skippedVersions = value['skippedVersions'];
  if (!Array.isArray(skippedVersions) || skippedVersions.length > 10) return bad();
  const skipped: string[] = [];
  for (const v of skippedVersions as unknown[]) {
    if (!isStr(v, 1, 64)) return bad();
    skipped.push(v);
  }
  const auditRetentionDays = value['auditRetentionDays'];
  if (!isInt(auditRetentionDays) || auditRetentionDays < 30 || auditRetentionDays > 3650) return bad();
  const auditMaxEntries = value['auditMaxEntries'];
  if (!isInt(auditMaxEntries) || auditMaxEntries < 1000 || auditMaxEntries > 100000) return bad();
  const adblockGlobalEnabled = value['adblockGlobalEnabled'];
  const faviconsEnabled = value['faviconsEnabled'];
  const crashDumpsEnabled = value['crashDumpsEnabled'];
  if (!isBool(adblockGlobalEnabled) || !isBool(faviconsEnabled) || !isBool(crashDumpsEnabled)) {
    return bad();
  }
  if (value['schemaVersion'] !== 3) return bad();

  return {
    ok: true,
    value: {
      theme,
      accentColor,
      fontSize,
      reducedMotion,
      viewMode,
      sidebarCollapsed,
      autoLockMinutes,
      lockOnSleep,
      lockOnTray,
      closeToTray,
      launchAtLogin,
      defaultUserAgent,
      healthCheckMinutes,
      backupEnabled,
      backupIntervalHours,
      backupRetention,
      notificationsEnabled,
      notificationTypes: {
        sessionExpired: notificationTypes['sessionExpired'],
        backupFailed: notificationTypes['backupFailed'],
        updateAvailable: notificationTypes['updateAvailable'],
      },
      hotkeys: {
        openDashboard: hotkeys['openDashboard'],
        openPalette: hotkeys['openPalette'],
      },
      telemetryEnabled: false,
      allowExternalBrowserForPopups,
      confirmLargeBulkOpen,
      updateChannel,
      updateCheckHours,
      skippedVersions: skipped,
      auditRetentionDays,
      auditMaxEntries,
      adblockGlobalEnabled,
      faviconsEnabled,
      crashDumpsEnabled,
      schemaVersion: 3,
    },
  };
}
