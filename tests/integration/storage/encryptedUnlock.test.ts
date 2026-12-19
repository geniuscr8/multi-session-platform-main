import { describe, expect, it } from 'vitest';
import {
  StoreSetHolder,
  createStoreSet,
  recreateEncryptedStores,
} from '../../../src/main/accounts/storeSet.js';
import { KeyCache } from '../../../src/main/security/keyCache.js';
import { LockStateMachine } from '../../../src/main/security/lockState.js';
import { createLockService } from '../../../src/main/security/lockService.js';
import { FakeKdf } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';

const PASSWORD = 'correct-password-42';

function makeWiring(ctx: ReturnType<typeof makeStorageContext>, configured: boolean) {
  const keyCache = new KeyCache();
  const lockState = new LockStateMachine({ keyCache, clock: ctx.clock });
  if (configured) lockState.markConfigured();
  const storeSetDeps = {
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    recovery: ctx.recovery,
    paths: ctx.paths,
    random: ctx.random,
    guardLocked: () => lockState.isConfigured() && !lockState.isUnlocked(),
  };
  const holder = new StoreSetHolder(createStoreSet(storeSetDeps, null));
  const lock = createLockService({
    fs: ctx.fs,
    random: ctx.random,
    kdf: new FakeKdf(),
    clock: ctx.clock,
    paths: ctx.paths,
    lockState,
    keyCache,
    recovery: ctx.recovery,
    audit: { record: () => undefined },
    onUnlocked: async (ark) => {
      await recreateEncryptedStores(holder, storeSetDeps, ark);
    },
  });
  return { holder, lock, lockState, keyCache };
}

describe('encrypted store recreation on unlock (plan Phase 17)', () => {
  it('fresh setup: unlock initializes encrypted stores, writes go only to .enc', async () => {
    const ctx = makeStorageContext();
    // Simulate configured-but-locked startup by wiring after setup below.
    const first = makeWiring(ctx, false);
    await first.lock.setup(PASSWORD);

    // Rebuild as a configured, locked app would at boot.
    const boot = makeWiring(ctx, true);
    await expect(boot.holder.accounts.list()).rejects.toMatchObject({
      code: 'LOCK_APP_LOCKED',
    });

    await boot.lock.unlock(PASSWORD);
    await boot.holder.accounts.add({ label: 'Secret', url: 'https://secret.example' });

    expect(ctx.fs.bytes.has(ctx.paths.accountsEncFile)).toBe(true);
    expect(ctx.fs.files.has(ctx.paths.accountsFile)).toBe(false);
    const raw = ctx.fs.bytes.get(ctx.paths.accountsEncFile) as Uint8Array;
    expect(new TextDecoder().decode(raw)).not.toContain('Secret');
    expect((await boot.holder.accounts.list()).map((a) => a.label)).toEqual(['Secret']);
    expect((await boot.holder.groups.list()).length).toBeGreaterThan(0);
    expect(await boot.holder.config.get()).toMatchObject({ theme: 'dark' });
  });

  it('migrates pre-existing plaintext accounts on unlock', async () => {
    const ctx = makeStorageContext();
    const plain = makeWiring(ctx, false);
    await plain.holder.accounts.add({ label: 'Legacy', url: 'https://legacy.example' });
    await plain.lock.setup(PASSWORD);
    expect(ctx.fs.files.has(ctx.paths.accountsFile)).toBe(true);

    const boot = makeWiring(ctx, true);
    await boot.lock.unlock(PASSWORD);

    expect(ctx.fs.files.has(ctx.paths.accountsFile)).toBe(false);
    expect(ctx.fs.bytes.has(ctx.paths.accountsEncFile)).toBe(true);
    expect((await boot.holder.accounts.list()).map((a) => a.label)).toEqual(['Legacy']);
  });

  it('re-locks store access after lock()', async () => {
    const ctx = makeStorageContext();
    const w = makeWiring(ctx, false);
    await w.lock.setup(PASSWORD);
    await w.lock.unlock(PASSWORD);
    await w.holder.accounts.add({ label: 'One', url: 'https://one.example' });

    await w.lock.lock();
    await expect(w.holder.accounts.list()).rejects.toMatchObject({ code: 'LOCK_APP_LOCKED' });
    await expect(w.holder.accounts.add({ label: 'Two', url: 'https://two.example' })).rejects.toMatchObject({
      code: 'LOCK_APP_LOCKED',
    });

    // Unlocking again restores access to the same encrypted data.
    await w.lock.unlock(PASSWORD);
    expect((await w.holder.accounts.list()).map((a) => a.label)).toEqual(['One']);
  });
});
