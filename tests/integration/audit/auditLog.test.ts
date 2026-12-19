import { describe, expect, it } from 'vitest';
import { AuditLog } from '../../../src/main/system/auditLog.js';
import { deriveStoreKey } from '../../../src/main/security/keyHierarchy.js';
import { STORE_KEY_LABELS } from '../../../src/shared/constants.js';
import { makeStorageContext } from '../../helpers/storage.js';

const ARK = new Uint8Array(32).fill(31);

function makeLog(
  ctx: ReturnType<typeof makeStorageContext>,
  overrides: { maxEntries?: number; segmentMaxRecords?: number; locked?: boolean } = {},
) {
  return new AuditLog({
    fs: ctx.fs,
    random: ctx.random,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    getKey: () => {
      if (overrides.locked === true) throw new Error('locked');
      return deriveStoreKey(ARK, STORE_KEY_LABELS.audit);
    },
    getConfig: () =>
      Promise.resolve({
        auditRetentionDays: 3650,
        auditMaxEntries: overrides.maxEntries ?? 10000,
      }),
    ...(overrides.segmentMaxRecords !== undefined
      ? { segmentMaxRecords: overrides.segmentMaxRecords }
      : {}),
  });
}

describe('encrypted audit log (plan §7.9, D-06)', () => {
  it('appends, lists newest-first, and filters by type/subject/range', async () => {
    const ctx = makeStorageContext();
    const log = makeLog(ctx);
    await log.append('account.add', 'gmail-work', {});
    ctx.clock.advance(1000);
    await log.append('account.remove', 'gmail-work', {});
    await log.append('app.unlock', null, {});

    const all = await log.list({});
    expect(all.total).toBe(3);
    expect(all.entries.map((e) => e.seq)).toEqual([3, 2, 1]);

    const bySubject = await log.list({ subjectId: 'gmail-work' });
    expect(bySubject.total).toBe(2);

    const byType = await log.list({ types: ['app.unlock'] });
    expect(byType.entries.map((e) => e.type)).toEqual(['app.unlock']);

    ctx.clock.advance(2 * 24 * 60 * 60 * 1000);
    const today = await log.list({ range: 'today' });
    expect(today.total).toBe(0);
    const week = await log.list({ range: '7d' });
    expect(week.total).toBe(3);
  });

  it('rotates segments at the record limit', async () => {
    const ctx = makeStorageContext();
    const log = makeLog(ctx, { segmentMaxRecords: 3 });
    for (let i = 0; i < 7; i += 1) {
      await log.append('account.open', 'a', {});
    }
    const names = [...ctx.fs.bytes.keys()].filter((k) => k.endsWith('.seg')).sort();
    expect(names).toHaveLength(3);
    expect((await log.list({})).total).toBe(7);
  });

  it('detects gaps from a corrupted frame', async () => {
    const ctx = makeStorageContext();
    const log = makeLog(ctx);
    await log.append('account.add', 'a', {});
    await log.append('account.add', 'b', {});
    await log.append('account.add', 'c', {});

    const segPath = `${ctx.paths.auditDir}/audit-1.seg`;
    const bytes = ctx.fs.bytes.get(segPath) as Uint8Array;
    const corrupted = bytes.slice();
    // Flip a byte inside the second frame's ciphertext region.
    corrupted[corrupted.length - 5] = (corrupted[corrupted.length - 5] ?? 0) ^ 0xff;
    await ctx.fs.writeBytes(segPath, corrupted);

    const records = await log.readAll();
    expect(records.map((r) => r.seq)).toEqual([1, 2]);
    expect(await log.findGaps(records)).toEqual([3]);
  });

  it('prunes oldest segments beyond maxEntries and audits the prune', async () => {
    const ctx = makeStorageContext();
    const log = makeLog(ctx, { maxEntries: 5, segmentMaxRecords: 3 });
    for (let i = 0; i < 8; i += 1) {
      await log.append('account.open', 'a', {});
    }
    const all = await log.readAll();
    expect(all.length).toBeLessThanOrEqual(6);
    expect(all.some((r) => r.type === 'audit.pruned')).toBe(true);
    // Seq numbers stay monotonic across pruning.
    const seqs = all.map((r) => r.seq);
    expect(seqs).toEqual([...seqs].sort((x, y) => x - y));
  });

  it('rejects appends and lists while locked', async () => {
    const ctx = makeStorageContext();
    const log = makeLog(ctx, { locked: true });
    await expect(log.append('app.unlock', null, {})).rejects.toMatchObject({
      code: 'LOCK_APP_LOCKED',
    });
    await expect(log.list({})).rejects.toMatchObject({ code: 'LOCK_APP_LOCKED' });
  });

  it('sanitizes details before persisting', async () => {
    const ctx = makeStorageContext();
    const log = makeLog(ctx);
    await log.append('account.update', 'user@example.com', {
      code: 'C:\\Users\\bob\\x',
      count: 1,
    });
    const result = await log.list({});
    expect(result.entries[0]?.subjectId).toBeNull();
    expect(JSON.stringify(result.entries[0]?.detail)).not.toContain('bob');
    expect(JSON.stringify(result.entries[0]?.detail)).not.toContain('@example.com');
  });
});
