import type { ClockPort, FileSystemPort, RandomSource } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import { migrateAllStores, storeEncryptionFor } from '../migrations/encryptionMigration.js';
import { createAccountsStore, type AccountsStore } from './store.js';
import { createGroupStore, type GroupStore } from './groupStore.js';
import { createConfigStore, type ConfigStore } from './configStore.js';
import type { RecoveryRegistry } from './recovery.js';
import type { StoreEncryption } from './store.js';
import { createWorkspaceStore, type WorkspaceStore } from '../features/workspaces.js';
import { createTemplateStore, type TemplateStore } from '../features/templates.js';

/**
 * The three core stores as one recreatable set (plan Phase 17): created
 * plaintext before setup, recreated encrypted on unlock. IPC channels
 * read through the holder so recreation needs no re-registration.
 */
export interface StoreSet {
  accounts: AccountsStore;
  groups: GroupStore;
  config: ConfigStore;
  workspaces: WorkspaceStore;
  templates: TemplateStore;
}

export interface StoreSetDeps {
  fs: FileSystemPort;
  clock: ClockPort;
  logger: Logger;
  recovery: RecoveryRegistry;
  paths: AppPaths;
  random: RandomSource;
  guardLocked?: () => boolean;
  /** Runs after plaintext migration, before stores are recreated (self-heal). */
  onMigrated?: (ark: Uint8Array) => Promise<void>;
}

export class StoreSetHolder {
  constructor(public current: StoreSet) {}

  set(next: StoreSet): void {
    this.current = next;
  }

  get accounts(): AccountsStore {
    return this.current.accounts;
  }

  get groups(): GroupStore {
    return this.current.groups;
  }

  get config(): ConfigStore {
    return this.current.config;
  }

  get workspaces(): WorkspaceStore {
    return this.current.workspaces;
  }

  get templates(): TemplateStore {
    return this.current.templates;
  }
}

export function createStoreSet(
  deps: StoreSetDeps,
  encryption: { ark: Uint8Array } | null,
): StoreSet {
  const { fs, clock, logger, recovery, paths, random } = deps;
  const enc = (store: 'accounts' | 'groups' | 'config' | 'workspaces' | 'templates'): StoreEncryption | undefined =>
    encryption === null ? undefined : storeEncryptionFor(encryption.ark, store, random);
  const guard = deps.guardLocked !== undefined ? { guardLocked: deps.guardLocked } : {};

  const accountsEnc = enc('accounts');
  const groupsEnc = enc('groups');
  const configEnc = enc('config');
  const workspacesEnc = enc('workspaces');
  const templatesEnc = enc('templates');

  return {
    accounts: createAccountsStore({
      fs, clock, logger, recovery, paths, random,
      ...(accountsEnc !== undefined ? { encryption: accountsEnc } : {}),
      ...guard,
    }),
    groups: createGroupStore({
      fs, clock, logger, recovery, paths,
      ...(groupsEnc !== undefined ? { encryption: groupsEnc } : {}),
      ...guard,
    }),
    config: createConfigStore({
      fs, clock, logger, recovery, paths,
      ...(configEnc !== undefined ? { encryption: configEnc } : {}),
      ...guard,
    }),
    workspaces: createWorkspaceStore({
      fs, clock, logger, recovery, paths, random,
      ...(workspacesEnc !== undefined ? { encryption: workspacesEnc } : {}),
      ...guard,
    }),
    templates: createTemplateStore({
      fs, clock, logger, recovery, paths, random,
      ...(templatesEnc !== undefined ? { encryption: templatesEnc } : {}),
      ...guard,
    }),
  };
}

/**
 * Unlock-time recreation (plan Phase 17): migrate plaintext stores,
 * then swap to encrypted stores. On a genuinely fresh encrypted profile
 * (none of the three .enc files exist), initialize defaults encrypted
 * so later deletions are detectable as corruption instead of first run.
 */
export async function recreateEncryptedStores(
  holder: StoreSetHolder,
  deps: StoreSetDeps,
  ark: Uint8Array,
): Promise<StoreSet> {
  const { fs, paths, random } = deps;
  await migrateAllStores({ fs, random, paths, ark });
  await deps.onMigrated?.(ark);

  const set = createStoreSet(deps, { ark });
  holder.set(set);

  const anyEncExists =
    (await fs.exists(paths.accountsEncFile)) ||
    (await fs.exists(paths.groupsEncFile)) ||
    (await fs.exists(paths.configEncFile));
  if (!anyEncExists) {
    // Order matters: config and groups initialize while accounts.enc is
    // still absent (their first-run checks key off it), then accounts.
    await set.config.reset();
    await set.groups.list();
    await set.accounts.save([]);
  }
  return set;
}
