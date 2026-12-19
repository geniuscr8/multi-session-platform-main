import { describe, expect, it } from 'vitest';
import { AuditExportService } from '../../../src/main/backup/auditExport.js';
import { AuditLog } from '../../../src/main/system/auditLog.js';
import { decryptBundleBytes } from '../../../src/main/backup/bundle.js';
import { deriveStoreKey } from '../../../src/main/security/keyHierarchy.js';
import { STORE_KEY_LABELS } from '../../../src/shared/constants.js';
import { defaultConfig } from '../../../src/shared/types.js';
import { FakeKdf, FakeFileSystem } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';

const ARK = new Uint8Array(32).fill(71);

function make(ctx: ReturnType<typeof makeStorageContext>) {
  const auditLog = new AuditLog({
    fs: ctx.fs,
    random: ctx.random,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    getKey: () => deriveStoreKey(ARK, STORE_KEY_LABELS.audit),
    getConfig: () => Promise.resolve(defaultConfig()),
  });
  const service = new AuditExportService({
    auditLog,
    fs: ctx.fs,
    random: ctx.random,
    clock: ctx.clock,
    paths: ctx.paths,
    kdf: new FakeKdf(),
    getAppVersion: () => 'test',
    getConfig: () => Promise.resolve(defaultConfig()),
  });
  return { auditLog, service };
}

describe('audit export and verify (plan Phase 30)', () => {
  it('verifies a clean chain with range and no gaps', async () => {
    const ctx = makeStorageContext();
    const { auditLog, service } = make(ctx);
    await auditLog.append('app.unlock', null, {});
    ctx.clock.advance(1000);
    await auditLog.append('account.add', 'acc-a', {});
    const verdict = await service.verify();
    expect(verdict.count).toBe(2);
    expect(verdict.gaps).toEqual([]);
    expect(verdict.duplicates).toEqual([]);
    expect(verdict.range?.from).toBe('2026-01-01T00:00:00.000Z');
  });

  it('detects a sequence gap after tampering', async () => {
    const ctx = makeStorageContext();
    const { auditLog, service } = make(ctx);
    await auditLog.append('app.unlock', null, {});
    await auditLog.append('account.add', 'a', {});
    await auditLog.append('account.open', 'a', {});
    const path = `${ctx.paths.auditDir}/audit-1.seg`;
    const bytes = ctx.fs.bytes.get(path) as Uint8Array;
    const copy = bytes.slice();
    copy[copy.length - 4] = (copy[copy.length - 4] ?? 0) ^ 0xff;
    await ctx.fs.writeBytes(path, copy);

    const verdict = await service.verify();
    expect(verdict.gaps.length).toBeGreaterThan(0);
  });

  it('exports an encrypted bundle decryptable only with the export password', async () => {
    const ctx = makeStorageContext();
    const { auditLog, service } = make(ctx);
    await auditLog.append('account.add', 'acc-a', { count: 1 });

    const { path } = await service.exportEncrypted('export-password-99');
    expect(ctx.fs.bytes.has(path)).toBe(true);

    const kdf = new FakeKdf();
    const manifestSalt = new Uint8Array(16);
    void manifestSalt;
    const bytes = ctx.fs.bytes.get(path) as Uint8Array;
    // Wrong password fails; right password recovers the audit records.
    const { parseBundle } = await import('../../../src/main/backup/bundle.js');
    const manifest = parseBundle(bytes).manifest;
    expect(manifest.kind).toBe('export');
    expect(manifest.kdf.algorithm).toBe('argon2id');
    if (manifest.kdf.algorithm === 'argon2id') {
      const salt = new Uint8Array(Buffer.from(manifest.kdf.salt, 'base64'));
      const wrongKey = await kdf.derive('wrong-password-99', salt, {
        memoryKiB: manifest.kdf.memoryKiB,
        iterations: manifest.kdf.iterations,
        parallelism: manifest.kdf.parallelism,
        outputBytes: 32,
      });
      expect(() => decryptBundleBytes(bytes, wrongKey)).toThrowError(
        expect.objectContaining({ code: 'TRANSFER_PASSWORD_WRONG' }),
      );
      const rightKey = await kdf.derive('export-password-99', salt, {
        memoryKiB: manifest.kdf.memoryKiB,
        iterations: manifest.kdf.iterations,
        parallelism: manifest.kdf.parallelism,
        outputBytes: 32,
      });
      const { payload } = decryptBundleBytes(bytes, rightKey);
      expect(payload.auditLog).toHaveLength(1);
      expect(payload.auditLog?.[0]?.type).toBe('account.add');
    }
  });

  it('rejects short export passwords and writes plain JSON exports', async () => {
    const ctx = makeStorageContext();
    const { auditLog, service } = make(ctx);
    await auditLog.append('app.lock', null, {});
    await expect(service.exportEncrypted('short')).rejects.toMatchObject({
      code: 'LOCK_PASSWORD_WEAK',
    });
    const { path } = await service.exportJson();
    const parsed = JSON.parse(ctx.fs.files.get(path) as string) as Array<{ type: string }>;
    expect(parsed.map((r) => r.type)).toEqual(['app.lock']);
  });
});

void FakeFileSystem;
