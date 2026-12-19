import { describe, expect, it } from 'vitest';
import { createAccountsStore } from '../../../src/main/accounts/store.js';
import { createGroupStore } from '../../../src/main/accounts/groupStore.js';
import { migrateAllStores, storeEncryptionFor } from '../../../src/main/migrations/encryptionMigration.js';
import { deriveStoreKey } from '../../../src/main/security/keyHierarchy.js';
import { STORE_KEY_LABELS } from '../../../src/shared/constants.js';
import { FakeRandom } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';

const ARK = new Uint8Array(32).fill(11);

function plainStores(ctx: ReturnType<typeof makeStorageContext>) {
  return {
    accounts: createAccountsStore({
      fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
      recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
    }),
    groups: createGroupStore({
      fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
      recovery: ctx.recovery, paths: ctx.paths,
    }),
  };
}

function encryptedStores(ctx: ReturnType<typeof makeStorageContext>, ark: Uint8Array) {
  return {
    accounts: createAccountsStore({
      fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
      recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
      encryption: storeEncryptionFor(ark, 'accounts', ctx.random),
    }),
    groups: createGroupStore({
      fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
      recovery: ctx.recovery, paths: ctx.paths,
      encryption: storeEncryptionFor(ark, 'groups', ctx.random),
    }),
  };
}

describe('encrypted stores (plan Phase 17)', () => {
  it('migrates plaintext stores, then reads and writes encrypted', async () => {
    const ctx = makeStorageContext();
    const plain = plainStores(ctx);
    await plain.accounts.add({ label: 'Keep me', url: 'https://keep.example' });
    await plain.groups.list(); // persists seeds

    const result = await migrateAllStores({
      fs: ctx.fs, random: ctx.random, paths: ctx.paths, ark: ARK,
    });
    expect(result.accounts).toBe('migrated');
    expect(result.groups).toBe('migrated');
    expect(ctx.fs.files.has(ctx.paths.accountsFile)).toBe(false);
    expect(ctx.fs.bytes.has(ctx.paths.accountsEncFile)).toBe(true);

    const encrypted = encryptedStores(ctx, ARK);
    const accounts = await encrypted.accounts.list();
    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.label).toBe('Keep me');
    expect((await encrypted.groups.list()).length).toBeGreaterThan(0);

    // Writes land only in the encrypted file, with no readable JSON.
    await encrypted.accounts.add({ label: 'Secret label', url: 'https://secret.example' });
    const raw = ctx.fs.bytes.get(ctx.paths.accountsEncFile) as Uint8Array;
    expect(new TextDecoder().decode(raw)).not.toContain('Secret label');
    expect(ctx.fs.files.has(ctx.paths.accountsFile)).toBe(false);
  });

  it('is idempotent across repeated migrateAllStores calls', async () => {
    const ctx = makeStorageContext();
    const plain = plainStores(ctx);
    await plain.accounts.add({ label: 'One', url: 'https://one.example' });
    const deps = { fs: ctx.fs, random: ctx.random, paths: ctx.paths, ark: ARK };
    expect((await migrateAllStores(deps)).accounts).toBe('migrated');
    expect((await migrateAllStores(deps)).accounts).toBe('already-migrated');
    expect(await encryptedStores(ctx, ARK).accounts.list()).toHaveLength(1);
  });

  it('recovers a tampered primary from .bak.1', async () => {
    const ctx = makeStorageContext();
    const plain = plainStores(ctx);
    await plain.accounts.add({ label: 'One', url: 'https://one.example' });
    await migrateAllStores({ fs: ctx.fs, random: ctx.random, paths: ctx.paths, ark: ARK });
    const encrypted = encryptedStores(ctx, ARK);
    await encrypted.accounts.add({ label: 'Two', url: 'https://two.example' });

    // Tamper with the primary ciphertext.
    const bytes = ctx.fs.bytes.get(ctx.paths.accountsEncFile) as Uint8Array;
    const tampered = bytes.slice();
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
    await ctx.fs.writeBytes(ctx.paths.accountsEncFile, tampered);

    const recovered = await encryptedStores(ctx, ARK).accounts.list();
    expect(recovered.map((a) => a.label)).toEqual(['One']);
  });

  it('enters RECOVERY_REQUIRED with the wrong ARK', async () => {
    const ctx = makeStorageContext();
    const plain = plainStores(ctx);
    await plain.accounts.add({ label: 'One', url: 'https://one.example' });
    await migrateAllStores({ fs: ctx.fs, random: ctx.random, paths: ctx.paths, ark: ARK });

    const wrongArk = deriveStoreKey(new Uint8Array(32).fill(99), STORE_KEY_LABELS.accounts);
    void wrongArk;
    const wrong = new Uint8Array(32).fill(99);
    await expect(encryptedStores(ctx, wrong).accounts.list()).rejects.toMatchObject({
      code: 'RECOVERY_REQUIRED',
    });
    expect(ctx.recovery.isRequired()).toBe(true);
  });

  it('derives distinct store keys from one ARK', () => {
    const random = new FakeRandom();
    const accounts = storeEncryptionFor(ARK, 'accounts', random);
    const groups = storeEncryptionFor(ARK, 'groups', random);
    expect(accounts.key).not.toEqual(groups.key);
    expect(accounts.keyId).not.toBe(groups.keyId);
    expect(accounts.key).toEqual(deriveStoreKey(ARK, STORE_KEY_LABELS.accounts));
  });
});
