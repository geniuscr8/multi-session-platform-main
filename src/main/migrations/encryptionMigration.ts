import { AppError } from '../../shared/errors.js';
import type { FileSystemPort, RandomSource } from '../platform/types.js';
import { deriveStoreKey } from '../security/keyHierarchy.js';
import { KEY_IDS, type KeyId } from '../security/encryption.js';
import { STORE_KEY_LABELS } from '../../shared/constants.js';
import type { AppPaths } from '../system/paths.js';
import { validateAccountList, validateConfig, validateGroupList } from '../accounts/validation.js';
import { mergeConfig } from '../accounts/configStore.js';
import { readEncrypted, writeEncrypted } from '../security/envelope.js';

/**
 * One-store plaintext → encrypted migration (plan Phase 17). Idempotent:
 * safe to retry after a crash. The plaintext file is deleted only after
 * the encrypted file decrypts and matches. If both exist and differ, a
 * conflict is reported and nothing is deleted.
 */
export interface EncryptionMigrationOptions {
  fs: FileSystemPort;
  random: RandomSource;
  plaintextFile: string;
  encryptedFile: string;
  keyId: KeyId;
  key: Uint8Array;
  /** Throws when the plaintext content is invalid (do not migrate garbage). */
  validate: (plaintext: string) => void;
}

export type MigrationOutcome = 'migrated' | 'already-migrated' | 'nothing';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export async function migratePlaintextToEncrypted(
  options: EncryptionMigrationOptions,
): Promise<MigrationOutcome> {
  const { fs, random, plaintextFile, encryptedFile, keyId, key, validate } = options;
  const deps = { fs, random };

  const plainExists = await fs.exists(plaintextFile);
  const encExists = await fs.exists(encryptedFile);

  if (!plainExists) return encExists ? 'already-migrated' : 'nothing';

  const plaintext = await fs.readText(plaintextFile);
  validate(plaintext);

  if (encExists) {
    const existing = await readEncrypted(encryptedFile, keyId, key, deps);
    if (existing !== null && decoder.decode(existing) === plaintext) {
      await fs.remove(plaintextFile);
      return 'already-migrated';
    }
    throw new AppError(
      'STORE_CORRUPT',
      'plaintext and encrypted store differ; refusing to delete plaintext',
    );
  }

  await writeEncrypted(encryptedFile, keyId, key, encoder.encode(plaintext), deps);

  // Verify before deleting the only other copy.
  const verified = await readEncrypted(encryptedFile, keyId, key, deps);
  if (verified === null || decoder.decode(verified) !== plaintext) {
    throw new AppError('STORE_WRITE_FAILED', 'encrypted store failed verification');
  }
  await fs.remove(plaintextFile);
  return 'migrated';
}

/** Build the per-store encryption context from the unlocked ARK. */
export function storeEncryptionFor(
  ark: Uint8Array,
  store: 'accounts' | 'groups' | 'config' | 'workspaces' | 'templates' | 'lastSession',
  random: RandomSource,
): { key: Uint8Array; keyId: KeyId; random: RandomSource } {
  const label = STORE_KEY_LABELS[store];
  return { key: deriveStoreKey(ark, label), keyId: KEY_IDS[store], random };
}

export interface MigrateAllStoresDeps {
  fs: FileSystemPort;
  random: RandomSource;
  paths: AppPaths;
  ark: Uint8Array;
}

export interface MigrateAllResult {
  accounts: MigrationOutcome;
  groups: MigrationOutcome;
  config: MigrationOutcome;
}

function jsonValidator(parse: (input: unknown) => { ok: boolean }): (text: string) => void {
  return (text) => {
    let json: unknown;
    try {
      json = JSON.parse(text) as unknown;
    } catch {
      throw new AppError('STORE_CORRUPT', 'plaintext store is not valid JSON');
    }
    if (!parse(json).ok) throw new AppError('STORE_CORRUPT', 'plaintext store failed validation');
  };
}

/**
 * Migrate all three stores on first unlock after upgrade (plan Phase 17).
 * Idempotent; safe to call on every unlock.
 */
export async function migrateAllStores(deps: MigrateAllStoresDeps): Promise<MigrateAllResult> {
  const { fs, random, paths, ark } = deps;
  const accounts = storeEncryptionFor(ark, 'accounts', random);
  const groups = storeEncryptionFor(ark, 'groups', random);
  const config = storeEncryptionFor(ark, 'config', random);

  return {
    accounts: await migratePlaintextToEncrypted({
      fs, random, plaintextFile: paths.accountsFile, encryptedFile: paths.accountsEncFile,
      keyId: accounts.keyId, key: accounts.key,
      validate: jsonValidator((input) => validateAccountList(input)),
    }),
    groups: await migratePlaintextToEncrypted({
      fs, random, plaintextFile: paths.groupsFile, encryptedFile: paths.groupsEncFile,
      keyId: groups.keyId, key: groups.key,
      validate: jsonValidator((input) => validateGroupList(input)),
    }),
    config: await migratePlaintextToEncrypted({
      fs, random, plaintextFile: paths.configFile, encryptedFile: paths.configEncFile,
      keyId: config.keyId, key: config.key,
      validate: (text) => {
        let json: unknown;
        try { json = JSON.parse(text) as unknown; } catch { throw new AppError('STORE_CORRUPT', 'config is not valid JSON'); }
        if (!validateConfig(mergeConfig(json)).ok) throw new AppError('CONFIG_VALUE_INVALID', 'config failed validation');
      },
    }),
  };
}
