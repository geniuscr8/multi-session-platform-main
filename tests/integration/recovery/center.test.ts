import { describe, expect, it } from 'vitest';
import { createAccountsStore } from '../../../src/main/accounts/store.js';
import { createConfigStore } from '../../../src/main/accounts/configStore.js';
import { createGroupStore } from '../../../src/main/accounts/groupStore.js';
import { BackupService } from '../../../src/main/backup/autoBackup.js';
import { RestoreService } from '../../../src/main/backup/restore.js';
import { SelfHealService } from '../../../src/main/backup/selfHeal.js';
import { IntegrityService } from '../../../src/main/backup/integrity.js';
import { RecoveryCenterService, resetPhraseFor } from '../../../src/main/features/recoveryCenter.js';
import { createTemplateStore } from '../../../src/main/features/templates.js';
import { createWorkspaceStore } from '../../../src/main/features/workspaces.js';
import { WindowRegistry } from '../../../src/main/windows/registry.js';
import { deriveStoreKey } from '../../../src/main/security/keyHierarchy.js';
import { storeEncryptionFor } from '../../../src/main/migrations/encryptionMigration.js';
import { STORE_KEY_LABELS } from '../../../src/shared/constants.js';
import { FakeKdf, FakeRandom, FakeWindow } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';
import { AuditLog } from '../../../src/main/system/auditLog.js';

const ARK = new Uint8Array(32).fill(81);

function makeStack(ctx: ReturnType<typeof makeStorageContext>) {
  ctx.fs.clockNow = ctx.clock.now().getTime();
  const accounts = createAccountsStore({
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
  const workspaces = createWorkspaceStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
    encryption: storeEncryptionFor(ARK, 'workspaces', ctx.random),
  });
  const templates = createTemplateStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
    encryption: storeEncryptionFor(ARK, 'templates', ctx.random),
  });
  const audit = { record: () => undefined };
  const auditLog = new AuditLog({
    fs: ctx.fs, random: ctx.random, clock: ctx.clock, logger: ctx.logger,
    paths: ctx.paths,
    getKey: () => deriveStoreKey(ARK, STORE_KEY_LABELS.audit),
    getConfig: () => config.get(),
  });
  const backup = new BackupService({
    fs: ctx.fs, random: ctx.random, clock: ctx.clock, logger: ctx.logger,
    paths: ctx.paths, audit, kdf: new FakeKdf(), getAppVersion: () => 'test',
    getAutoKey: () => deriveStoreKey(ARK, STORE_KEY_LABELS.backup),
    getAccounts: () => accounts.list(),
    getGroups: () => groups.list(),
    getConfig: () => config.get(),
    getAuditRecords: () => auditLog.readAll(),
  });
  const registry = new WindowRegistry();
  const restore = new RestoreService({
    backup, fs: ctx.fs, clock: ctx.clock, logger: ctx.logger, paths: ctx.paths,
    random: new FakeRandom(), audit,
    accounts: () => accounts, groups: () => groups, config: () => config, registry,
  });
  const getKeyForStore = (store: 'accounts' | 'groups' | 'config' | 'workspaces' | 'templates') =>
    deriveStoreKey(ARK, STORE_KEY_LABELS[store]);
  const heal = new SelfHealService({
    fs: ctx.fs, random: ctx.random, clock: ctx.clock, logger: ctx.logger,
    paths: ctx.paths, audit, recovery: ctx.recovery, backup,
    descriptors: IntegrityService.descriptors(ctx.paths, ctx.clock),
    getKeyForStore,
  });
  const center = new RecoveryCenterService({
    heal, backup, restore, auditLog, audit,
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger, paths: ctx.paths, registry,
    accounts: () => accounts, groups: () => groups, config: () => config,
    workspaces: () => workspaces, templates: () => templates,
  });
  return { accounts, backup, center, registry };
}

async function corrupt(ctx: ReturnType<typeof makeStorageContext>, path: string): Promise<void> {
  const bytes = ctx.fs.bytes.get(path) as Uint8Array;
  const copy = bytes.slice();
  copy[copy.length - 3] = (copy[copy.length - 3] ?? 0) ^ 0xff;
  await ctx.fs.writeBytes(path, copy);
}

describe('recovery center (plan Phase 31)', () => {
  it('reset requires the typed phrase and writes a pre-reset backup first', async () => {
    const ctx = makeStorageContext();
    const { accounts, center } = makeStack(ctx);
    await accounts.add({ label: 'One', url: 'https://one.example' });

    await expect(center.resetStore('accounts', 'RESET WRONG')).rejects.toMatchObject({
      code: 'IPC_PAYLOAD_INVALID',
    });
    expect(await accounts.list()).toHaveLength(1);

    const result = await center.resetStore('accounts', resetPhraseFor('accounts'));
    expect(result.backup).toMatch(/^bk-/);
    expect(await accounts.list()).toEqual([]);
  });

  it('resetting accounts closes their windows', async () => {
    const ctx = makeStorageContext();
    const { accounts, center, registry } = makeStack(ctx);
    const a = await accounts.add({ label: 'One', url: 'https://one.example' });
    const win = new FakeWindow({ width: 800, height: 600, title: 'A' });
    registry.set(a.id, win);
    await center.resetStore('accounts', resetPhraseFor('accounts'));
    expect(win.closed).toBe(true);
  });

  it('repairStore heals a corrupt store from its backup generation', async () => {
    const ctx = makeStorageContext();
    const { accounts, center } = makeStack(ctx);
    await accounts.add({ label: 'One', url: 'https://one.example' });
    await accounts.add({ label: 'Two', url: 'https://two.example' });
    await corrupt(ctx, ctx.paths.accountsEncFile);

    const { events } = await center.repairStore('accounts');
    expect(events).toContainEqual(expect.objectContaining({ store: 'accounts', source: '.bak.1' }));
    expect((await accounts.list()).map((a) => a.label)).toEqual(['One']);
  });

  it('rollback restores state and records a pre-rollback backup', async () => {
    const ctx = makeStorageContext();
    const { accounts, backup, center } = makeStack(ctx);
    await accounts.add({ label: 'One', url: 'https://one.example' });
    const target = await backup.createVerified('auto');
    await accounts.add({ label: 'Two', url: 'https://two.example' });

    const result = await center.rollback(target.filename);
    expect(result.restoredAccounts).toBe(1);
    expect((await accounts.list()).map((a) => a.label)).toEqual(['One']);
    expect((await backup.list()).some((b) => b.kind === 'pre-rollback')).toBe(true);
  });

  it('crash history prunes dumps older than 90 days', async () => {
    const ctx = makeStorageContext();
    const { center } = makeStack(ctx);
    const now = ctx.clock.now().getTime();
    ctx.fs.clockNow = now - 100 * 24 * 60 * 60 * 1000;
    await ctx.fs.writeBytes(`${ctx.paths.crashesDir}/old.dmp`, new Uint8Array([1]));
    ctx.fs.clockNow = now;
    await ctx.fs.writeBytes(`${ctx.paths.crashesDir}/fresh.dmp`, new Uint8Array([2]));

    const summary = await center.crashHistorySummary();
    expect(summary.crashDumpCount).toBe(1);
    expect(ctx.fs.bytes.has(`${ctx.paths.crashesDir}/old.dmp`)).toBe(false);
    expect(ctx.fs.bytes.has(`${ctx.paths.crashesDir}/fresh.dmp`)).toBe(true);
  });
});
