import { defaultConfig, type Account, type Config, type Group, type Template, type Workspace } from '../../shared/types.js';
import type { Api, IpcResult } from '../../shared/types.js';
import { uniqueSlug } from '../../main/sessions/partitions.js';
import { validateAccountList, validateConfig, validateGroupList, normalizeUrl } from '../../main/accounts/validation.js';

/** Shallow-merge stored config over defaults, dropping unknown keys. */
function mergeConfig(stored: unknown): Record<string, unknown> {
  const defaults = defaultConfig() as unknown as Record<string, unknown>;
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return { ...defaults };
  const input = stored as Record<string, unknown>;
  const merged: Record<string, unknown> = {};
  for (const key of Object.keys(defaults)) {
    const value = input[key];
    const fallback = defaults[key];
    if (
      value !== undefined &&
      typeof value === 'object' &&
      value !== null &&
      !Array.isArray(value) &&
      typeof fallback === 'object' &&
      fallback !== null &&
      !Array.isArray(fallback)
    ) {
      merged[key] = { ...(fallback as Record<string, unknown>), ...(value as Record<string, unknown>) };
    } else {
      merged[key] = value !== undefined ? value : fallback;
    }
  }
  return merged;
}

/**
 * In-browser implementation of the preload API contract (web target).
 * Persists to localStorage; validation is shared with the Electron main
 * process. Electron-only operations (opening isolated session windows,
 * real lock/unlock) return FEATURE_NOT_READY — see docs/DECISIONS.md
 * (web-companion amendment). Extracting validation/partitions into
 * src/shared is the planned cleanup.
 */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const STORAGE_KEY = 'msp-web-v1';

interface WebStore {
  accounts: Account[];
  groups: Group[];
  config: Config;
  workspaces: Workspace[];
  templates: Template[];
}

function seedGroups(): Group[] {
  const createdAt = new Date().toISOString();
  return [
    { id: 'work', label: 'Work', color: '#4f8cff', sortOrder: 0 },
    { id: 'personal', label: 'Personal', color: '#8b5cf6', sortOrder: 1 },
    { id: 'social', label: 'Social', color: '#10b981', sortOrder: 2 },
    { id: 'finance', label: 'Finance', color: '#f59e0b', sortOrder: 3 },
  ].map((g) => ({ ...g, createdAt, schemaVersion: 1 as const }));
}

function defaultStore(): WebStore {
  return { accounts: [], groups: seedGroups(), config: defaultConfig(), workspaces: [], templates: [] };
}

function loadStore(storage: KeyValueStorage): WebStore {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return defaultStore();
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const accounts = validateAccountList(parsed['accounts'] ?? []);
    const groups = validateGroupList(parsed['groups'] ?? []);
    const config = validateConfig(mergeConfig(parsed['config'] ?? {}));
    const workspaces = (Array.isArray(parsed['workspaces']) ? parsed['workspaces'] : []) as Workspace[];
    return {
      accounts: accounts.ok ? accounts.value : [],
      groups: groups.ok && groups.value.length > 0 ? groups.value : seedGroups(),
      config: config.ok ? config.value : defaultConfig(),
      workspaces: workspaces.filter((w) => typeof w?.id === 'string' && Array.isArray(w?.slots)),
      templates: (Array.isArray(parsed['templates']) ? parsed['templates'] : []) as Template[],
    };
  } catch {
    return defaultStore();
  }
}

function saveStore(storage: KeyValueStorage, store: WebStore): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(store));
}

function randomPartitionKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const ok = <T>(data: T): IpcResult<T> => ({ ok: true, data });
const notReady = <T>(): IpcResult<T> => ({
  ok: false,
  error: { code: 'FEATURE_NOT_READY', message: 'This feature is not available yet.', retryable: false },
});
const fail = <T>(code: 'ACCOUNT_NOT_FOUND' | 'ACCOUNT_ID_DUPLICATE' | 'ACCOUNT_LABEL_INVALID' | 'ACCOUNT_URL_INVALID' | 'GROUP_ID_INVALID' | 'CONFIG_VALUE_INVALID', message: string): IpcResult<T> => ({
  ok: false,
  error: { code, message, retryable: false },
});

export function createWebApi(storage: KeyValueStorage = window.localStorage): Api {
  let store = loadStore(storage);
  const persist = (): void => saveStore(storage, store);

  return {
    app: {
      getVersion: () => Promise.resolve(ok({ version: '0.1.0-web', electron: 'web', node: 'web' })),
      getPaths: () => Promise.resolve(ok({ dataDir: 'localStorage', logsDir: 'localStorage', backupsDir: 'localStorage' })),
      quit: () => Promise.resolve(notReady()),
      wipeAll: () => Promise.resolve(notReady()),
      openCrashesFolder: () => Promise.resolve(notReady()),
      copyText: (text) => {
        void navigator.clipboard?.writeText(text).catch(() => undefined);
        return Promise.resolve(ok(null));
      },
    },
    lock: {
      status: () =>
        Promise.resolve(ok({ locked: false, configured: false, lastUnlockAt: null, recoveryRequired: false })),
      setup: () => Promise.resolve(notReady()),
      unlock: () => Promise.resolve(notReady()),
      lock: () => Promise.resolve(notReady()),
      changePassword: () => Promise.resolve(notReady()),
    },
    accounts: {
      list: () => Promise.resolve(ok([...store.accounts].sort((a, b) => a.sortOrder - b.sortOrder))),
      get: (id) => {
        const found = store.accounts.find((a) => a.id === id);
        return Promise.resolve(found !== undefined ? ok(found) : fail('ACCOUNT_NOT_FOUND', 'Account not found.'));
      },
      add: (input) => {
        const label = input.label.trim();
        if (label.length < 1 || label.length > 80) {
          return Promise.resolve(fail('ACCOUNT_LABEL_INVALID', 'Enter a label between 1 and 80 characters.'));
        }
        const url = normalizeUrl(input.url);
        if (url === null) return Promise.resolve(fail('ACCOUNT_URL_INVALID', 'Enter a valid http(s) URL.'));
        let id: string;
        if (input.id !== undefined) {
          if (store.accounts.some((a) => a.id === input.id)) {
            return Promise.resolve(fail('ACCOUNT_ID_DUPLICATE', 'An account with that ID already exists.'));
          }
          id = input.id;
        } else {
          id = uniqueSlug(label, new Set(store.accounts.map((a) => a.id)));
        }
        const now = new Date().toISOString();
        const account: Account = {
          id,
          partitionKey: randomPartitionKey(),
          label,
          url,
          group: input.group ?? null,
          tags: [],
          notes: null,
          pinned: false,
          sortOrder: store.accounts.length,
          userAgent: null,
          adblockEnabled: false,
          healthCheckExempt: false,
          email: null,
          windowState: null,
          healthStatus: 'unknown',
          lastVerifiedAt: null,
          lastOpenedAt: null,
          createdAt: now,
          updatedAt: now,
          schemaVersion: 1,
        };
        store = { ...store, accounts: [...store.accounts, account] };
        persist();
        return Promise.resolve(ok(account));
      },
      update: (id, patch) => {
        const index = store.accounts.findIndex((a) => a.id === id);
        if (index < 0) return Promise.resolve(fail('ACCOUNT_NOT_FOUND', 'Account not found.'));
        const current = store.accounts[index] as Account;
        const updated: Account = { ...current, ...patch, updatedAt: new Date().toISOString() };
        store.accounts[index] = updated;
        persist();
        return Promise.resolve(ok(updated));
      },
      open: () => Promise.resolve(notReady()),
      copyEmail: () => Promise.resolve(notReady()),
      openExternal: () => Promise.resolve(notReady()),
      openMany: () => Promise.resolve(notReady()),
      remove: (id) => {
        if (!store.accounts.some((a) => a.id === id)) {
          return Promise.resolve(fail('ACCOUNT_NOT_FOUND', 'Account not found.'));
        }
        store = {
          ...store,
          accounts: store.accounts
            .filter((a) => a.id !== id)
            .map((a, i) => ({ ...a, sortOrder: i })),
        };
        persist();
        return Promise.resolve(ok(null));
      },
      reorder: (ids) => {
        const byId = new Map(store.accounts.map((a) => [a.id, a]));
        if (ids.length !== store.accounts.length || !ids.every((id) => byId.has(id))) {
          return Promise.resolve(notReady());
        }
        store = {
          ...store,
          accounts: ids.map((id, i) => ({ ...(byId.get(id) as Account), sortOrder: i })),
        };
        persist();
        return Promise.resolve(ok(null));
      },
    },
    groups: {
      list: () => Promise.resolve(ok(store.groups)),
      add: (input) => {
        if (store.groups.some((g) => g.id === input.id)) {
          return Promise.resolve(fail('GROUP_ID_INVALID', 'That group ID is not valid.'));
        }
        const group: Group = {
          id: input.id,
          label: input.label,
          color: input.color,
          sortOrder: store.groups.length,
          createdAt: new Date().toISOString(),
          schemaVersion: 1,
        };
        store = { ...store, groups: [...store.groups, group] };
        persist();
        return Promise.resolve(ok(group));
      },
      update: (id, patch) => {
        const index = store.groups.findIndex((g) => g.id === id);
        if (index < 0) return Promise.resolve(fail('GROUP_ID_INVALID', 'That group ID is not valid.'));
        const updated = { ...(store.groups[index] as Group), ...patch };
        store.groups[index] = updated;
        persist();
        return Promise.resolve(ok(updated));
      },
      remove: (id) => {
        store = { ...store, groups: store.groups.filter((g) => g.id !== id) };
        persist();
        return Promise.resolve(ok(null));
      },
    },
    settings: {
      get: () => Promise.resolve(ok(store.config)),
      set: (patch) => {
        const merged = validateConfig(mergeConfig({ ...store.config, ...patch }));
        if (!merged.ok) return Promise.resolve(fail('CONFIG_VALUE_INVALID', 'That setting value is not valid.'));
        store = { ...store, config: merged.value };
        persist();
        return Promise.resolve(ok(merged.value));
      },
      reset: () => {
        store = { ...store, config: defaultConfig() };
        persist();
        return Promise.resolve(ok(store.config));
      },
    },
    sessions: {
      status: (id) => {
        const found = store.accounts.find((a) => a.id === id);
        return Promise.resolve(
          found !== undefined
            ? ok({ healthStatus: found.healthStatus, lastVerifiedAt: found.lastVerifiedAt })
            : fail('ACCOUNT_NOT_FOUND', 'Account not found.'),
        );
      },
      checkNow: () => Promise.resolve(notReady()),
      listOpen: () => Promise.resolve(ok([])),
      clear: () => Promise.resolve(notReady()),
      closeWindow: () => Promise.resolve(notReady()),
      screenshot: () => Promise.resolve(notReady()),
      extract: () => Promise.resolve(notReady()),
      networkLog: () => Promise.resolve(ok([])),
      networkClear: () => Promise.resolve(notReady()),
    },
    workspaces: {
      list: () => Promise.resolve(ok(store.workspaces)),
      save: () => Promise.resolve({ ok: false, error: { code: 'WORKSPACE_EMPTY', message: 'No windows are open.', retryable: false } }),
      open: () => Promise.resolve(notReady()),
      update: () => Promise.resolve(notReady()),
      remove: () => Promise.resolve(notReady()),
    },
    templates: {
      list: () => Promise.resolve(ok(store.templates)),
      add: () => Promise.resolve(notReady()),
      remove: () => Promise.resolve(notReady()),
      apply: () => Promise.resolve(notReady()),
    },
    backup: {
      list: () => Promise.resolve(ok([])),
      create: () => Promise.resolve(notReady()),
      verify: () => Promise.resolve(notReady()),
      restore: () => Promise.resolve(notReady()),
      delete: () => Promise.resolve(notReady()),
    },
    recovery: {
      crashHistory: () => Promise.resolve(ok({ crashedLastRun: false, entries: [] })),
      reopenLastSession: () => Promise.resolve(notReady()),
      rollback: () => Promise.resolve(notReady()),
      repairStore: () => Promise.resolve(notReady()),
      resetStore: () => Promise.resolve(notReady()),
    },
    integrity: {
      run: () => Promise.resolve(notReady()),
      report: () =>
        Promise.resolve(ok({
          runAt: null,
          stores: [],
          backups: [],
          partitions: [],
          warnings: [],
          healEvents: [],
          dataLoss: false,
          sizes: { storesBytes: 0, backupsBytes: 0, partitionsBytes: 0, totalBytes: 0 },
        })),
      cleanOrphans: () => Promise.resolve(notReady()),
      dismissHealReport: () => Promise.resolve(ok(null)),
    },
    update: {
      status: () => Promise.resolve(ok({ state: 'idle' as const, version: null, percent: null, error: null })),
      check: () => Promise.resolve(notReady()),
      install: () => Promise.resolve(notReady()),
      skipVersion: () => Promise.resolve(notReady()),
    },
    diagnostics: {
      snapshot: () => Promise.resolve(notReady()),
    },
    audit: {
      list: () => Promise.resolve(ok({ entries: [], total: 0 })),
      export: () => Promise.resolve(notReady()),
      verify: () => Promise.resolve(notReady()),
    },
    notifications: {
      on: () => () => undefined,
    },
  };
}
