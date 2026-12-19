import { describe, expect, it } from 'vitest';
import { createAccountsStore } from '../../../src/main/accounts/store.js';
import { createConfigStore } from '../../../src/main/accounts/configStore.js';
import { createGroupStore } from '../../../src/main/accounts/groupStore.js';
import { BackupService } from '../../../src/main/backup/autoBackup.js';
import { RestoreService } from '../../../src/main/backup/restore.js';
import {
  decryptBundleBytes,
  encryptBundleBytes,
  parseBundle,
  type BackupPayload,
} from '../../../src/main/backup/bundle.js';
import { deriveStoreKey } from '../../../src/main/security/keyHierarchy.js';
import { STORE_KEY_LABELS } from '../../../src/shared/constants.js';
import { FakeKdf, FakeRandom, FakeWindow } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';
import { WindowRegistry } from '../../../src/main/windows/registry.js';
import { defaultConfig, type Account } from '../../../src/shared/types.js';

const ARK = new Uint8Array(32).fill(41);
const KEY = deriveStoreKey(ARK, STORE_KEY_LABELS.backup);
const IV = new Uint8Array(12).fill(7);

function payload(accounts: Account[] = []): BackupPayload {
  return { accounts, groups: [], config: defaultConfig(), auditLog: null };
}

function account(id: string, partitionKey = 'd'.repeat(32)): Account {
  return {
    id,
    partitionKey,
    label: id,
    url: 'https://a.example',
    group: null,
    tags: [],
    notes: null,
    pinned: false,
    sortOrder: 0,
    userAgent: null,
    adblockEnabled: false,
    healthCheckExempt: false,
    email: null,
    windowState: null,
    healthStatus: 'unknown',
    lastVerifiedAt: null,
    lastOpenedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    schemaVersion: 1,
  };
}

describe('backup bundle format (plan §7.10)', () => {
  const options = {
    kind: 'auto' as const,
    appVersion: '0.1.0',
    createdAt: '2026-01-01T00:00:00.000Z',
    key: KEY,
    kdf: { algorithm: 'none' as const },
    iv: IV,
  };

  it('round-trips and self-verifies its checksum', () => {
    const bytes = encryptBundleBytes(payload([account('acc-a')]), options);
    const parsed = parseBundle(bytes);
    expect(parsed.checksumOk).toBe(true);
    const { payload: decoded, manifest } = decryptBundleBytes(bytes, KEY);
    expect(manifest.kind).toBe('auto');
    expect(decoded.accounts).toHaveLength(1);
    expect(decoded.accounts[0]?.id).toBe('acc-a');
  });

  it('detects tampering and wrong keys', () => {
    const bytes = encryptBundleBytes(payload(), options);
    const tampered = bytes.slice();
    tampered[tampered.length - 3] = (tampered[tampered.length - 3] ?? 0) ^ 0xff;
    expect(() => decryptBundleBytes(tampered, KEY)).toThrowError(
      expect.objectContaining({ code: 'BACKUP_CHECKSUM_MISMATCH' }),
    );
    expect(() =>
      decryptBundleBytes(bytes, deriveStoreKey(new Uint8Array(32).fill(42), STORE_KEY_LABELS.backup)),
    ).toThrowError(expect.objectContaining({ code: 'TRANSFER_PASSWORD_WRONG' }));
  });

  it('rejects future format versions instead of guessing', () => {
    const bytes = encryptBundleBytes(payload(), options);
    const future = bytes.slice();
    future[4] = 9;
    expect(() => parseBundle(future)).toThrowError(
      expect.objectContaining({ code: 'BACKUP_VERSION_UNSUPPORTED' }),
    );
  });

  it('rejects bundles with more than 1000 accounts', () => {
    const many = Array.from({ length: 1001 }, (_, i) => account(`acc-${i}`, String(i).repeat(32).slice(0, 32)));
    expect(() => encryptBundleBytes(payload(many), options)).toThrowError(
      expect.objectContaining({ code: 'BACKUP_TOO_LARGE' }),
    );
  });
});

function makeBackupStack(ctx: ReturnType<typeof makeStorageContext>) {
  ctx.fs.clockNow = ctx.clock.now().getTime();
  const accounts = createAccountsStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
  });
  const groups = createGroupStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths,
  });
  const config = createConfigStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths,
  });
  const registry = new WindowRegistry();
  const backup = new BackupService({
    fs: ctx.fs,
    random: ctx.random,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    audit: { record: () => undefined },
    kdf: new FakeKdf(),
    getAppVersion: () => 'test',
    getAutoKey: () => KEY,
    getAccounts: () => accounts.list(),
    getGroups: () => groups.list(),
    getConfig: () => config.get(),
    getAuditRecords: () => Promise.resolve(null),
  });
  const restore = new RestoreService({
    backup,
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    random: new FakeRandom(),
    audit: { record: () => undefined },
    accounts: () => accounts,
    groups: () => groups,
    config: () => config,
    registry,
  });
  return { accounts, groups, config, backup, restore, registry };
}

describe('backup service and restore (plan Phases 24–25)', () => {
  it('creates verified automatic backups listed in the manifest', async () => {
    const ctx = makeStorageContext();
    const { accounts, backup } = makeBackupStack(ctx);
    await accounts.add({ label: 'One', url: 'https://one.example' });

    const info = await backup.createVerified('auto');
    expect(info.verifiedAt).not.toBeNull();
    expect(ctx.fs.bytes.has(`${ctx.paths.backupsDir}/${info.filename}`)).toBe(true);
    expect((await backup.list()).map((b) => b.filename)).toEqual([info.filename]);
    expect(await backup.verify(info.filename)).toEqual({ valid: true });
  });

  it('manual exports need their password to verify and decrypt', async () => {
    const ctx = makeStorageContext();
    const { backup } = makeBackupStack(ctx);
    const info = await backup.createVerified('manual', 'export-password-9');
    await expect(backup.verify(info.filename)).resolves.toMatchObject({ valid: false });
    await expect(backup.verify(info.filename, 'export-password-9')).resolves.toEqual({ valid: true });
    await expect(backup.decryptFile(info.filename, 'wrong-password-9')).rejects.toMatchObject({
      code: 'TRANSFER_PASSWORD_WRONG',
    });
  });

  it('quarantines tampered backups in the sweep', async () => {
    const ctx = makeStorageContext();
    const { backup } = makeBackupStack(ctx);
    const info = await backup.createVerified('auto');
    const path = `${ctx.paths.backupsDir}/${info.filename}`;
    const bytes = ctx.fs.bytes.get(path) as Uint8Array;
    const tampered = bytes.slice();
    tampered[tampered.length - 2] = (tampered[tampered.length - 2] ?? 0) ^ 0xff;
    await ctx.fs.writeBytes(path, tampered);

    const sweep = await backup.sweepQuarantine();
    expect(sweep.quarantined).toEqual([info.filename]);
    expect(ctx.fs.bytes.has(`${ctx.paths.backupsDir}/quarantine/${info.filename}`)).toBe(true);
    expect(await backup.list()).toEqual([]);
  });

  it('replace restore reproduces the backed-up state and writes a pre-restore backup', async () => {
    const ctx = makeStorageContext();
    const { accounts, backup, restore } = makeBackupStack(ctx);
    await accounts.add({ label: 'One', url: 'https://one.example' });
    const backupInfo = await backup.createVerified('auto');

    await accounts.add({ label: 'Two', url: 'https://two.example' });
    const before = (await backup.list()).length;
    const result = await restore.restore(backupInfo.filename, 'replace');
    expect(result.restoredAccounts).toBe(1);
    expect((await accounts.list()).map((a) => a.label)).toEqual(['One']);
    expect((await backup.list()).length).toBe(before + 1); // pre-restore backup added
    expect((await backup.list()).some((b) => b.kind === 'pre-restore')).toBe(true);
  });

  it('merge restore renames colliding IDs and keeps both accounts', async () => {
    const ctx = makeStorageContext();
    const { accounts, backup, restore } = makeBackupStack(ctx);
    const original = await accounts.add({ label: 'One', url: 'https://one.example' });
    const backupInfo = await backup.createVerified('auto');
    await accounts.update(original.id, { label: 'One edited' });

    const result = await restore.restore(backupInfo.filename, 'merge');
    expect(result.renamed).toHaveLength(1);
    const labels = (await accounts.list()).map((a) => a.label).sort();
    expect(labels).toEqual(['One', 'One edited']);
  });

  it('closes windows for accounts removed by a replace restore', async () => {
    const ctx = makeStorageContext();
    const { accounts, backup, restore, registry } = makeBackupStack(ctx);
    const keep = await accounts.add({ label: 'Keep', url: 'https://keep.example' });
    const backupInfo = await backup.createVerified('auto');
    const extra = await accounts.add({ label: 'Extra', url: 'https://extra.example' });
    const keepWin = new FakeWindow({ width: 800, height: 600, title: 'K' });
    const extraWin = new FakeWindow({ width: 800, height: 600, title: 'E' });
    registry.set(keep.id, keepWin);
    registry.set(extra.id, extraWin);

    await restore.restore(backupInfo.filename, 'replace');
    expect(extraWin.closed).toBe(true);
    expect(keepWin.closed).toBe(false);
  });
});
