import { describe, expect, it } from 'vitest';
import { wipeAllData } from '../../../src/main/system/wipe.js';
import { FakeFileSystem } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';

class LockedPartitionsFs extends FakeFileSystem {
  override removeRecursive(path: string): Promise<void> {
    if (path.endsWith('Partitions')) return Promise.reject(new Error('locked'));
    return super.removeRecursive(path);
  }
}

describe('wipe all data (plan Phase 20)', () => {
  it('deletes stores, partitions, backups, and audit while keeping logs', async () => {
    const ctx = makeStorageContext();
    await ctx.fs.writeText(ctx.paths.accountsEncFile, 'enc');
    await ctx.fs.writeText(ctx.paths.masterKeyHeaderFile, '{}');
    await ctx.fs.writeText(`${ctx.paths.partitionsDir}/abc/Cookies`, 'x');
    await ctx.fs.writeText(`${ctx.paths.logsDir}/main.log`, 'keep me');
    await ctx.fs.writeText(`${ctx.paths.auditDir}/audit-1.seg`, 'seg');

    const result = await wipeAllData({ fs: ctx.fs, logger: ctx.logger, paths: ctx.paths });

    expect(result.failed).toEqual([]);
    expect(ctx.fs.files.has(ctx.paths.accountsEncFile)).toBe(false);
    expect(ctx.fs.files.has(ctx.paths.masterKeyHeaderFile)).toBe(false);
    expect(ctx.fs.files.has(`${ctx.paths.partitionsDir}/abc/Cookies`)).toBe(false);
    expect(ctx.fs.files.get(`${ctx.paths.logsDir}/main.log`)).toBe('keep me');
  });

  it('reports failures instead of claiming success', async () => {
    const ctx = makeStorageContext();
    const fs = new LockedPartitionsFs();
    fs.files.set(`${ctx.paths.partitionsDir}/abc/Cookies`, 'x');
    const result = await wipeAllData({ fs, logger: ctx.logger, paths: ctx.paths });
    expect(result.failed).toEqual([ctx.paths.partitionsDir]);
  });
});

import { makeIpcHarness } from '../../helpers/ipc.js';

describe('wipe via IPC (plan Phase 20)', () => {
  it('requires unlock and the typed phrase, then quits', async () => {
    const h = makeIpcHarness();
    // Locked (unconfigured): refused.
    expect(await h.ipc.invoke('app:wipeAll', { confirm: 'WIPE-ALL-DATA' })).toMatchObject({
      ok: false,
      error: { code: 'LOCK_APP_LOCKED' },
    });

    await h.ipc.invoke('lock:setup', { password: 'correct-password-42' });
    await h.ipc.invoke('lock:unlock', { password: 'correct-password-42' });
    await h.ipc.invoke('accounts:add', { label: 'Gone', url: 'https://gone.example' });

    expect(await h.ipc.invoke('app:wipeAll', { confirm: 'wrong' })).toMatchObject({
      ok: false,
      error: { code: 'IPC_PAYLOAD_INVALID' },
    });
    expect(h.ctx.fs.bytes.has(h.ctx.paths.accountsEncFile)).toBe(true);

    expect(await h.ipc.invoke('app:wipeAll', { confirm: 'WIPE-ALL-DATA' })).toEqual({
      ok: true,
      data: null,
    });
    expect(h.ctx.fs.bytes.has(h.ctx.paths.accountsEncFile)).toBe(false);
    expect(h.ctx.fs.files.has(h.ctx.paths.masterKeyHeaderFile)).toBe(false);
    expect(h.wipeCalls.quitAfter).toBe(1);
    expect(h.wipeCalls.closed).toBe(1);
  });
});
