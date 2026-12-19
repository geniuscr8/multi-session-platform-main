import type { ClockPort, FileSystemPort } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import { validateConfig } from './validation.js';
import type { RecoveryRegistry } from './recovery.js';
import { createJsonStore, type JsonStore, type StoreEncryption } from './store.js';
import { AppError } from '../../shared/errors.js';
import { defaultConfig, type Config } from '../../shared/types.js';

/**
 * Config store (plan §7.8): merges defaults, drops unknown keys, validates
 * on every write. Invalid values are rejected with CONFIG_VALUE_INVALID
 * and nothing is applied.
 */
export interface ConfigStoreDeps {
  fs: FileSystemPort;
  clock: ClockPort;
  logger: Logger;
  recovery: RecoveryRegistry;
  paths: AppPaths;
  /** When set (post-unlock), persist to config.enc instead of config.json. */
  encryption?: StoreEncryption;
  guardLocked?: () => boolean;
}

export interface ConfigStore {
  get(): Promise<Config>;
  set(patch: Partial<Config>): Promise<Config>;
  reset(): Promise<Config>;
  /** Replace the full config (restore paths). */
  save(config: Config): Promise<void>;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Merge stored values over defaults, dropping unknown keys. Nested objects
 * merge per field so a new nested setting gets its default without a
 * migration (plan §7.8).
 */
export function mergeConfig(stored: unknown): Record<string, unknown> {
  const defaults = defaultConfig() as unknown as Record<string, unknown>;
  if (!isPlainRecord(stored)) return { ...defaults };
  const merged: Record<string, unknown> = {};
  for (const key of Object.keys(defaults)) {
    if (!(key in stored)) {
      merged[key] = defaults[key];
      continue;
    }
    const storedValue = stored[key];
    const defaultValue = defaults[key];
    if (isPlainRecord(defaultValue) && isPlainRecord(storedValue)) {
      merged[key] = { ...defaultValue, ...storedValue };
    } else {
      merged[key] = storedValue;
    }
  }
  return merged;
}

export function createConfigStore(deps: ConfigStoreDeps): ConfigStore {
  const { fs, clock, logger, recovery, paths } = deps;
  const store: JsonStore<Config> = createJsonStore<Config>({
    name: 'config',
    file: deps.encryption !== undefined ? paths.configEncFile : paths.configFile,
    dataDir: paths.dataDir,
    fs,
    clock,
    logger,
    recovery,
    parse: (input) => validateConfig(mergeConfig(input)),
    serialize: (config) => config,
    defaults: () => defaultConfig(),
    ...(deps.encryption !== undefined ? { encryption: deps.encryption } : {}),
    ...(deps.guardLocked !== undefined ? { lockedWhen: deps.guardLocked } : {}),
    // Config has canonical defaults: a missing config file falls back
    // to defaults regardless of load order (.bak recovery applies first).
    hasOtherArtifacts: () => Promise.resolve(false),
  });

  return {
    get: () => store.load(),
    set: (patch) =>
      store.mutate((current) => {
        const merged = mergeConfig({ ...current, ...patch });
        const check = validateConfig(merged);
        if (!check.ok) throw new AppError(check.code);
        return { next: check.value, result: check.value };
      }),
    reset: () =>
      store.mutate(() => {
        const defaults = defaultConfig();
        return { next: defaults, result: defaults };
      }),
    save: (config) => store.save(config),
  };
}
