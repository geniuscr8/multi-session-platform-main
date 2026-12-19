import { describe, expect, it } from 'vitest';
import { createAccountsStore, type AccountsStore } from '../../../src/main/accounts/store.js';
import { createConfigStore } from '../../../src/main/accounts/configStore.js';
import { createGroupStore } from '../../../src/main/accounts/groupStore.js';
import { BackupService } from '../../../src/main/backup/autoBackup.js';
import { IntegrityService } from '../../../src/main/backup/integrity.js';
import { SelfHealService } from '../../../src/main/backup/selfHeal.js';
import { deriveStoreKey } from '../../../src/main/security/keyHierarchy.js';
import { STORE_KEY_LABELS } from '../../../src/shared/constants.js';
import { storeEncryptionFor } from '../../../src/main/migrations/encryptionMigration.js';
import { FakeKdf } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';

const ARK = new Uint8Array(32).fill(61);

function makeStack(ctx: ReturnType<typeof makeStorageContext>) {
  ctx.fs.clockNow = ctx.clock.now().getTime();
  const accounts: AccountsStore = createAccountsStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
    encryption: storeEncryptionFor(ARK, 'accounts', ctx.random),
  });
  const groups = createGroupStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths,
    encryption: storeEncryptionFor(ARK, 'groups', ctx.random),
  });
  const config = createConfigStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths,
    encryption: storeEncryptionFor(ARK, 'config', ctx.random),
  });
  const backup = new BackupService({
    fs: ctx.fs, random: ctx.random, clock: ctx.clock, logger: ctx.logger,
    paths: ctx.paths, audit: { record: () => undefined }, kdf: new FakeKdf(),
    getAppVersion: () => 'test',
    getAutoKey: () => deriveStoreKey(ARK, STORE_KEY_LABELS.backup),
    getAccounts: () => accounts.list(),
    getGroups: () => groups.list(),
    getConfig: () => config.get(),
    getAuditRecords: () => Promise.resolve(null),
  });
  const getKeyForStore = (store: 'accounts' | 'groups' | 'config' | 'workspaces' | 'templates') =>
    deriveStoreKey(ARK, STORE_KEY_LABELS[store]);
  const descriptors = IntegrityService.descriptors(ctx.paths, ctx.clock);
  const heal = new SelfHealService({
    fs: ctx.fs, random: ctx.random, clock: ctx.clock, logger: ctx.logger,
    paths: ctx.paths, audit: { record: () => undefined }, recovery: ctx.recovery,
    backup, descriptors, getKeyForStore,
  });
  const integrity = new IntegrityService({
    fs: ctx.fs, random: ctx.random, clock: ctx.clock, logger: ctx.logger,
    paths: ctx.paths, audit: { record: () => undefined }, backup, heal,
    descriptors,
    getKeyForStore,
    getPartitionKeys: () =>
      accounts.list().then((list) => list.map((a) => a.partitionKey)),
  });
  return { accounts, groups, config, backup, heal, integrity };
}

async function corruptFile(ctx: ReturnType<typeof makeStorageContext>, path: string): Promise<void> {
  const bytes = ctx.fs.bytes.get(path) as Uint8Array;
  const copy = bytes.slice();
  copy[copy.length - 3] = (copy[copy.length - 3] ?? 0) ^ 0xff;
  await ctx.fs.writeBytes(path, copy);
}

describe('store self-healing (plan Phase 27)', () => {
  it('recovers a corrupt primary from .bak.1', async () => {
    const ctx = makeStorageContext();
    const { accounts, heal } = makeStack(ctx);
    await accounts.add({ label: 'One', url: 'https://one.example' });
    await accounts.add({ label: 'Two', url: 'https://two.example' }); // bak.1 now holds [One]
    await corruptFile(ctx, ctx.paths.accountsEncFile);

    const events = await heal.runHealing();
    expect(events).toContainEqual(
      expect.objectContaining({ store: 'accounts', source: '.bak.1', dataLoss: false }),
    );
    expect((await accounts.list()).map((a) => a.label)).toEqual(['One']);
  });

  it('heals from the latest automatic backup when local copies are gone', async () => {
    const ctx = makeStorageContext();
    const { accounts, backup, heal } = makeStack(ctx);
    await accounts.add({ label: 'One', url: 'https://one.example' });
    await backup.createVerified('auto');

    await corruptFile(ctx, ctx.paths.accountsEncFile);
    for (const bak of [1, 2, 3]) {
      const path = `${ctx.paths.accountsEncFile}.bak.${bak}`;
      if (ctx.fs.bytes.has(path)) await corruptFile(ctx, path);
    }

    const events = await heal.runHealing();
    expect(events).toContainEqual(
      expect.objectContaining({ store: 'accounts', source: 'backup', dataLoss: true }),
    );
    expect((await accounts.list()).map((a) => a.label)).toEqual(['One']);
  });

  it('resets to defaults with dataLoss when everything is corrupt', async () => {
    const ctx = makeStorageContext();
    const { accounts, heal } = makeStack(ctx);
    await accounts.add({ label: 'One', url: 'https://one.example' });
    await corruptFile(ctx, ctx.paths.accountsEncFile);
    for (const key of [...ctx.fs.bytes.keys()]) {
      if (key.includes('.bak.')) await corruptFile(ctx, key);
    }

    const events = await heal.runHealing();
    expect(events).toContainEqual(
      expect.objectContaining({ store: 'accounts', source: 'defaults', dataLoss: true }),
    );
    expect(await accounts.list()).toEqual([]);
    expect(heal.hasUndismissedReport()).toBe(true);
    heal.dismissReport();
    expect(heal.hasUndismissedReport()).toBe(false);
  });

  it('leaves healthy stores untouched', async () => {
    const ctx = makeStorageContext();
    const { accounts, heal } = makeStack(ctx);
    await accounts.add({ label: 'One', url: 'https://one.example' });
    expect(await heal.runHealing()).toEqual([]);
  });
});

describe('integrity check and orphan guard (plan Phase 28)', () => {
  it('flags orphans, blocks cleanup after data loss, then allows it after dismissal + rerun', async () => {
    const ctx = makeStorageContext();
    const { accounts, heal, integrity } = makeStack(ctx);
    const keep = await accounts.add({ label: 'Keep', url: 'https://keep.example' });
    const orphanKey = 'e'.repeat(32);
    await ctx.fs.writeText(`${ctx.paths.partitionsDir}/${keep.partitionKey}/Cookies`, 'x');
    await ctx.fs.writeText(`${ctx.paths.partitionsDir}/${orphanKey}/Cookies`, 'y');

    const report = await integrity.runIntegrityCheck();
    expect(report.partitions.find((p) => p.partitionKey === orphanKey)?.orphan).toBe(true);
    expect(report.partitions.find((p) => p.partitionKey === keep.partitionKey)?.orphan).toBe(false);
    expect(report.warnings.some((w) => w.startsWith('orphan-partitions'))).toBe(true);

    // Back up the healthy state so healing restores (with dataLoss) instead of resetting.
    const { backup } = makeStack(ctx);
    await backup.createVerified('auto');

    // Force a data-loss heal, then cleanup must be blocked.
    await corruptFile(ctx, ctx.paths.accountsEncFile);
    for (const key of [...ctx.fs.bytes.keys()]) {
      if (key.includes('.bak.')) await corruptFile(ctx, key);
    }
    await heal.runHealing();
    await expect(integrity.cleanOrphans()).rejects.toMatchObject({
      code: 'ORPHAN_CLEANUP_BLOCKED',
    });
    expect(ctx.fs.files.has(`${ctx.paths.partitionsDir}/${orphanKey}/Cookies`)).toBe(true);

    integrity.dismissHealReport();
    await integrity.runIntegrityCheck();
    const cleaned = await integrity.cleanOrphans();
    expect(cleaned.deleted).toEqual([orphanKey]);
    expect(ctx.fs.files.has(`${ctx.paths.partitionsDir}/${orphanKey}/Cookies`)).toBe(false);
    expect(ctx.fs.files.has(`${ctx.paths.partitionsDir}/${keep.partitionKey}/Cookies`)).toBe(true);
  });

  it('warns about plaintext leftovers and unexpected files', async () => {
    const ctx = makeStorageContext();
    const { accounts, integrity } = makeStack(ctx);
    await accounts.add({ label: 'One', url: 'https://one.example' });
    await ctx.fs.writeText(ctx.paths.accountsFile, '[]');
    await ctx.fs.writeText(`${ctx.paths.dataDir}/mystery.bin`, 'x');

    const report = await integrity.runIntegrityCheck();
    expect(report.warnings).toContain('plaintext-leftover:accounts');
    expect(report.warnings).toContain('unexpected-file:mystery.bin');
    expect(report.sizes.totalBytes).toBeGreaterThan(0);
  });
});
