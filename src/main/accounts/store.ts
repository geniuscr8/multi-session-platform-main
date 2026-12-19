import type { ErrorCode } from '../../shared/errorCodes.js';
import { AppError } from '../../shared/errors.js';
import type { Account } from '../../shared/types.js';
import type { ClockPort, FileSystemPort, RandomSource } from '../platform/types.js';
import { newPartitionKey, uniqueSlug, validateAccountId } from '../sessions/partitions.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import { readEncrypted, writeEncrypted } from '../security/envelope.js';
import type { KeyId } from '../security/encryption.js';
import { writeAtomic } from './atomicWrite.js';
import type { RecoveryRegistry, RecoveryStoreName } from './recovery.js';
import { normalizeUrl, validateAccount, validateAccountList } from './validation.js';

/**
 * Generic JSON store with atomic writes, `.bak` rotation, corruption
 * recovery, and a per-store mutex (plan §4.2, §7.0.4). When an
 * encryption context is supplied, the file layer is the `MSP1`
 * envelope (Phase 17) with identical recovery semantics.
 */
export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; code: ErrorCode; detail?: string };

/** When set, the store persists through the encrypted envelope. */
export interface StoreEncryption {
  key: Uint8Array;
  keyId: KeyId;
  random: RandomSource;
}

export interface JsonStoreOptions<T> {
  name: RecoveryStoreName;
  file: string;
  /** Directory guaranteed to exist before writes. */
  dataDir: string;
  fs: FileSystemPort;
  clock: ClockPort;
  logger: Logger;
  recovery: RecoveryRegistry;
  parse(input: unknown): ParseResult<T>;
  serialize(value: T): unknown;
  defaults(): T;
  /** True when files exist that prove this is not a first run. */
  hasOtherArtifacts(): Promise<boolean>;
  /** Persist seeded defaults on first run (groups only). */
  persistDefaultsOnFirstRun?: boolean;
  backups?: number;
  /** Encrypted-envelope configuration. Omit for plaintext (pre-Phase 17). */
  encryption?: StoreEncryption;
  /** When it returns true, every load/save fails with LOCK_APP_LOCKED. */
  lockedWhen?: () => boolean;
}

export interface JsonStore<T> {
  load(): Promise<T>;
  save(value: T): Promise<void>;
  mutate<R>(
    fn: (current: T) => { next: T; result: R } | Promise<{ next: T; result: R }>,
  ): Promise<R>;
}

function createMutex(): <R>(fn: () => Promise<R>) => Promise<R> {
  let tail: Promise<unknown> = Promise.resolve();
  return <R>(fn: () => Promise<R>): Promise<R> => {
    const run = tail.then(fn, fn);
    tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };
}

function corruptSuffix(iso: string): string {
  return iso.replace(/[:.]/g, '-');
}

export function createJsonStore<T>(options: JsonStoreOptions<T>): JsonStore<T> {
  const { fs, clock, logger, recovery, file, name } = options;
  const backups = options.backups ?? 3;
  const run = createMutex();
  const bakPath = (n: number): string => `${file}.bak.${n}`;

  async function readEach(path: string): Promise<ParseResult<T> | null> {
    if (!(await fs.exists(path))) return null;
    let raw: string;
    try {
      if (options.encryption !== undefined) {
        const plaintext = await readEncrypted(
          path,
          options.encryption.keyId,
          options.encryption.key,
          { fs, random: options.encryption.random },
        );
        if (plaintext === null) return null;
        raw = new TextDecoder().decode(plaintext);
      } else {
        raw = await fs.readText(path);
      }
    } catch (error) {
      const code =
        error instanceof AppError ? error.code : 'STORE_READ_FAILED';
      return { ok: false, code, detail: String(error) };
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return { ok: false, code: 'STORE_CORRUPT', detail: 'invalid JSON' };
    }
    return options.parse(json);
  }

  async function persistValue(value: T): Promise<void> {
    const serialized = `${JSON.stringify(options.serialize(value), null, 2)}\n`;
    if (options.encryption !== undefined) {
      await writeEncrypted(file, options.encryption.keyId, options.encryption.key, new TextEncoder().encode(serialized), {
        fs,
        random: options.encryption.random,
      });
      return;
    }
    await writeAtomic(fs, file, serialized);
  }

  async function recoverFromBackups(): Promise<T> {
    for (let n = 1; n <= backups; n += 1) {
      const candidate = await readEach(bakPath(n));
      if (candidate !== null && candidate.ok) {
        logger.warn(`${name}.store`, 'recovered from backup', { source: `.bak.${n}` });
        try {
          await persistValue(candidate.value);
        } catch {
          logger.warn(`${name}.store`, 'could not rewrite primary from backup');
        }
        return candidate.value;
      }
    }
    recovery.markRequired(name, 'no valid primary or backup', clock.nowIso());
    logger.error(`${name}.store`, 'no valid data source; recovery required');
    throw new AppError('RECOVERY_REQUIRED', `${name}: no valid data source`);
  }

  async function loadInner(): Promise<T> {
    if (options.lockedWhen?.() === true) throw new AppError('LOCK_APP_LOCKED');
    const primary = await readEach(file);
    if (primary !== null && primary.ok) return primary.value;

    if (primary !== null && !primary.ok) {
      // Corrupt primary: rename, never delete (plan §4.2/§7.0.4).
      const corrupt = `${file}.corrupt.${corruptSuffix(clock.nowIso())}`;
      await fs.rename(file, corrupt).catch(() => undefined);
      logger.warn(`${name}.store`, 'corrupt primary renamed', { code: primary.code });
      return recoverFromBackups();
    }

    // Primary missing.
    const bakExists = await fs.exists(bakPath(1));
    const otherArtifacts = await options.hasOtherArtifacts();
    if (bakExists || otherArtifacts) {
      return recoverFromBackups();
    }

    // First run.
    const seeded = options.defaults();
    if (options.persistDefaultsOnFirstRun === true) {
      await saveInner(seeded);
    }
    return seeded;
  }

  async function saveInner(value: T): Promise<void> {
    if (options.lockedWhen?.() === true) throw new AppError('LOCK_APP_LOCKED');
    const serialized = options.serialize(value);
    const check = options.parse(serialized);
    if (!check.ok) throw new AppError('STORE_WRITE_FAILED', `${name}: refusing to persist invalid data`);

    await fs.mkdir(options.dataDir);
    if (options.encryption !== undefined) {
      // envelope.ts owns rotation before its commit point.
      await persistValue(value);
      return;
    }
    // Rotate before the commit point: .bak.3 dropped, .2→.3, .1→.2, primary→.1
    await fs.remove(bakPath(backups)).catch(() => undefined);
    for (let n = backups - 1; n >= 1; n -= 1) {
      if (await fs.exists(bakPath(n))) await fs.rename(bakPath(n), bakPath(n + 1));
    }
    if (await fs.exists(file)) await fs.rename(file, bakPath(1));

    await persistValue(value);
  }

  return {
    load: () => run(loadInner),
    save: (value) => run(() => saveInner(value)),
    mutate: (fn) =>
      run(async () => {
        const current = await loadInner();
        const { next, result } = await fn(current);
        await saveInner(next);
        return result;
      }),
  };
}

/** Artifact check helper: any of these paths existing means "not first run". */
export function anyExists(fs: FileSystemPort, paths: string[]): () => Promise<boolean> {
  return async () => {
    for (const path of paths) {
      if (await fs.exists(path)) return true;
    }
    return false;
  };
}

/* ------------------------------------------------------------------ */
/* Accounts-specific store API (plan Phase 3: load/save/add/update/     */
/* remove/reorder, immutable IDs and partition keys).                   */
/* ------------------------------------------------------------------ */

export interface AccountsStoreDeps {
  fs: FileSystemPort;
  clock: ClockPort;
  logger: Logger;
  recovery: RecoveryRegistry;
  paths: AppPaths;
  random: RandomSource;
  /** When set (post-unlock), persist to accounts.enc instead of accounts.json. */
  encryption?: StoreEncryption;
  /** Blocks all access while locked (configured-but-locked startup). */
  guardLocked?: () => boolean;
}

export interface AddAccountInput {
  id?: string;
  label: string;
  url: string;
  group?: string | null;
}

/** Fields a caller may change; identity fields are immutable (plan §7.1). */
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
    | 'windowState'
    | 'healthStatus'
    | 'lastVerifiedAt'
    | 'lastOpenedAt'
  >
>;

export interface AccountsStore {
  list(): Promise<Account[]>;
  get(id: string): Promise<Account>;
  add(input: AddAccountInput): Promise<Account>;
  update(id: string, patch: AccountPatch): Promise<Account>;
  remove(id: string): Promise<void>;
  reorder(ids: string[]): Promise<void>;
  /** Replace the full account list (restore/init paths). */
  save(accounts: Account[]): Promise<void>;
}

export function createAccountsStore(deps: AccountsStoreDeps): AccountsStore {
  const { fs, clock, logger, recovery, paths, random } = deps;
  const store: JsonStore<Account[]> = createJsonStore<Account[]>({
    name: 'accounts',
    file: deps.encryption !== undefined ? paths.accountsEncFile : paths.accountsFile,
    dataDir: paths.dataDir,
    fs,
    clock,
    logger,
    recovery,
    parse: (input) => validateAccountList(input),
    serialize: (accounts) => accounts,
    defaults: () => [],
    ...(deps.encryption !== undefined ? { encryption: deps.encryption } : {}),
    ...(deps.guardLocked !== undefined ? { lockedWhen: deps.guardLocked } : {}),
    hasOtherArtifacts: anyExists(fs, [
      paths.masterKeyHeaderFile,
      paths.groupsFile,
      paths.configFile,
      paths.groupsEncFile,
      paths.configEncFile,
    ]),
  });

  function nextPartitionKey(taken: ReadonlySet<string>): string {
    for (;;) {
      const key = newPartitionKey(random);
      if (!taken.has(key)) return key;
    }
  }

  return {
    list: async () => (await store.load()).slice().sort((a, b) => a.sortOrder - b.sortOrder),
    get: async (id) => {
      const accounts = await store.load();
      const found = accounts.find((a) => a.id === id);
      if (found === undefined) throw new AppError('ACCOUNT_NOT_FOUND');
      return found;
    },
    add: (input) =>
      store.mutate((accounts) => {
        const label = input.label.trim();
        if (label.length < 1 || label.length > 80) {
          throw new AppError('ACCOUNT_LABEL_INVALID');
        }
        const url = normalizeUrl(input.url);
        if (url === null) throw new AppError('ACCOUNT_URL_INVALID');

        let id: string;
        if (input.id !== undefined) {
          const idCheck = validateAccountId(input.id);
          if (!idCheck.ok) throw new AppError(idCheck.code);
          if (accounts.some((a) => a.id === input.id)) {
            throw new AppError('ACCOUNT_ID_DUPLICATE');
          }
          id = input.id;
        } else {
          id = uniqueSlug(label, new Set(accounts.map((a) => a.id)));
        }

        const now = clock.nowIso();
        const candidate: Account = {
          id,
          partitionKey: nextPartitionKey(new Set(accounts.map((a) => a.partitionKey))),
          label,
          url,
          group: input.group ?? null,
          tags: [],
          notes: null,
          pinned: false,
          sortOrder: accounts.length,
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
        const check = validateAccount(candidate);
        if (!check.ok) throw new AppError(check.code);
        return { next: [...accounts, check.value], result: check.value };
      }),
    update: (id, patch) =>
      store.mutate((accounts) => {
        const index = accounts.findIndex((a) => a.id === id);
        if (index < 0) throw new AppError('ACCOUNT_NOT_FOUND');
        const current = accounts[index] as Account;
        const defined: AccountPatch = {};
        for (const [key, val] of Object.entries(patch)) {
          if (val !== undefined) (defined as Record<string, unknown>)[key] = val;
        }
        const candidate: Account = { ...current, ...defined, updatedAt: clock.nowIso() };
        const check = validateAccount(candidate);
        if (!check.ok) throw new AppError(check.code);
        const next = [...accounts];
        next[index] = check.value;
        return { next, result: check.value };
      }),
    remove: (id) =>
      store.mutate((accounts) => {
        if (!accounts.some((a) => a.id === id)) throw new AppError('ACCOUNT_NOT_FOUND');
        const next = accounts
          .filter((a) => a.id !== id)
          .map((a, index) => ({ ...a, sortOrder: index }));
        return { next, result: undefined };
      }),
    reorder: (ids) =>
      store.mutate((accounts) => {
        if (ids.length !== accounts.length || new Set(ids).size !== accounts.length) {
          throw new AppError('IPC_PAYLOAD_INVALID', 'reorder requires every account exactly once');
        }
        const known = new Set(accounts.map((a) => a.id));
        if (!ids.every((id) => known.has(id))) {
          throw new AppError('IPC_PAYLOAD_INVALID', 'reorder contains unknown account ID');
        }
        const byId = new Map(accounts.map((a) => [a.id, a]));
        const next = ids.map((id, index) => ({ ...(byId.get(id) as Account), sortOrder: index }));
        return { next, result: undefined };
      }),
    save: (accounts) => store.save(accounts),
  };
}
