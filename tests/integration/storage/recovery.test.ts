import { describe, expect, it } from 'vitest';
import { createAccountsStore } from '../../../src/main/accounts/store.js';
import { makeStorageContext, readLog } from '../../helpers/storage.js';

function makeStore(ctx: ReturnType<typeof makeStorageContext>) {
  return createAccountsStore({
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    recovery: ctx.recovery,
    paths: ctx.paths,
    random: ctx.random,
  });
}

describe('corruption and recovery (plan §4.2/§7.0.4, Phase 3)', () => {
  it('recovers from .bak.1 when the primary is corrupt, logs a warning', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    await store.add({ label: 'Keep me', url: 'https://keep.example' });
    // First save leaves the original (empty) primary as .bak.1; write a valid backup explicitly.
    const valid = JSON.stringify(await store.list());
    await ctx.fs.writeText(`${ctx.paths.accountsFile}.bak.1`, valid);
    await ctx.fs.writeText(ctx.paths.accountsFile, '{ not valid json');

    const recovered = await makeStore(ctx).list();
    expect(recovered).toHaveLength(1);
    expect(recovered[0]?.label).toBe('Keep me');
    expect(await readLog(ctx)).toContain('recovered from backup');
    const corrupt = [...ctx.fs.files.keys()].find((k) => k.includes('.corrupt.'));
    expect(corrupt).toBeDefined();
    expect(ctx.recovery.isRequired()).toBe(false);
  });

  it('enters RECOVERY_REQUIRED without resetting when nothing valid exists', async () => {
    const ctx = makeStorageContext();
    await ctx.fs.writeText(ctx.paths.accountsFile, 'garbage');
    const store = makeStore(ctx);
    await expect(store.list()).rejects.toMatchObject({ code: 'RECOVERY_REQUIRED' });
    expect(ctx.recovery.isRequired()).toBe(true);
    expect(ctx.recovery.all()[0]).toMatchObject({ store: 'accounts' });
    // Corrupt file renamed, never deleted, and no empty store written.
    expect(ctx.fs.files.has(ctx.paths.accountsFile)).toBe(false);
    expect([...ctx.fs.files.keys()].some((k) => k.includes('.corrupt.'))).toBe(true);
  });

  it('treats a missing store with other artifacts as corruption, not first run', async () => {
    const ctx = makeStorageContext();
    await ctx.fs.writeText(ctx.paths.masterKeyHeaderFile, '{}');
    const store = makeStore(ctx);
    await expect(store.list()).rejects.toMatchObject({ code: 'RECOVERY_REQUIRED' });
    expect(ctx.recovery.isRequired()).toBe(true);
  });

  it('keeps at most three .bak generations in order', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    await store.add({ label: 'One', url: 'https://1.example' });
    await store.add({ label: 'Two', url: 'https://2.example' });
    await store.add({ label: 'Three', url: 'https://3.example' });
    await store.add({ label: 'Four', url: 'https://4.example' });
    const baks = [...ctx.fs.files.keys()].filter((k) => k.includes('.bak.'));
    expect(baks.sort()).toEqual([
      `${ctx.paths.accountsFile}.bak.1`,
      `${ctx.paths.accountsFile}.bak.2`,
      `${ctx.paths.accountsFile}.bak.3`,
    ]);
    expect(JSON.parse(ctx.fs.files.get(`${ctx.paths.accountsFile}.bak.1`) as string)).toHaveLength(3);
  });
});
