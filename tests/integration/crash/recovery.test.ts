import { describe, expect, it } from 'vitest';
import { CrashRecordService } from '../../../src/main/system/crashRecord.js';
import { KeyCache } from '../../../src/main/security/keyCache.js';
import { deriveStoreKey } from '../../../src/main/security/keyHierarchy.js';
import { STORE_KEY_LABELS } from '../../../src/shared/constants.js';
import { WindowRegistry } from '../../../src/main/windows/registry.js';
import { FakeWindow } from '../../helpers/fakes.js';
import { makeIpcHarness } from '../../helpers/ipc.js';
import { makeStorageContext } from '../../helpers/storage.js';

const ARK = new Uint8Array(32).fill(51);
const flush = async (): Promise<void> => {
  await new Promise((r) => setTimeout(r, 0));
  await new Promise((r) => setTimeout(r, 0));
};

function makeService(ctx: ReturnType<typeof makeStorageContext>) {
  const registry = new WindowRegistry();
  const keyCache = new KeyCache();
  keyCache.setArk(ARK);
  const service = new CrashRecordService({
    fs: ctx.fs,
    random: ctx.random,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    registry,
    getKey: () => keyCache.getStoreKey(STORE_KEY_LABELS.lastSession),
    pid: 4242,
  });
  return { service, registry, keyCache };
}

describe('crash record (plan Phase 26)', () => {
  it('detects an unclean previous exit and writes a fresh lock', async () => {
    const ctx = makeStorageContext();
    const { service } = makeService(ctx);
    expect(await service.checkOnStartup()).toBe(false);
    expect(ctx.fs.files.has(ctx.paths.lockFile)).toBe(true);

    const second = makeService(ctx);
    expect(await second.service.checkOnStartup()).toBe(true);
    expect(second.service.wasCrashed).toBe(true);
  });

  it('clean quit removes the lock so the next start is not a crash', async () => {
    const ctx = makeStorageContext();
    const { service } = makeService(ctx);
    await service.checkOnStartup();
    await service.clearOnQuit();
    const next = makeService(ctx);
    expect(await next.service.checkOnStartup()).toBe(false);
  });

  it('persists open windows encrypted and reads them back', async () => {
    const ctx = makeStorageContext();
    const { service, registry } = makeService(ctx);
    const win = new FakeWindow({ width: 1000, height: 700, title: 'A' });
    win.bounds = { x: 40, y: 50, width: 1000, height: 700 };
    registry.set('acc-a', win);
    service.recordNow();
    await flush();

    const loaded = await service.loadLastSession();
    expect(loaded).toEqual([
      { accountId: 'acc-a', x: 40, y: 50, width: 1000, height: 700, maximized: false },
    ]);
    const raw = ctx.fs.bytes.get(ctx.paths.lastSessionEncFile) as Uint8Array;
    expect(new TextDecoder().decode(raw)).not.toContain('acc-a');
  });

  it('suspended recording (lock closes) preserves the pre-lock list', async () => {
    const ctx = makeStorageContext();
    const { service, registry } = makeService(ctx);
    const win = new FakeWindow({ width: 800, height: 600, title: 'A' });
    registry.set('acc-a', win);
    service.recordNow();
    await flush();

    service.suspend();
    win.close(); // lock-initiated close must not overwrite
    service.recordNow();
    await flush();

    const loaded = await service.loadLastSession();
    expect(loaded.map((s) => s.accountId)).toEqual(['acc-a']);
  });

  it('derives keys independently of the accounts store key', () => {
    expect(deriveStoreKey(ARK, STORE_KEY_LABELS.lastSession)).not.toEqual(
      deriveStoreKey(ARK, STORE_KEY_LABELS.accounts),
    );
  });
});

describe('crash recovery channels', () => {
  it('reopens last session with saved geometry and clears the record', async () => {
    const h = makeIpcHarness();
    await h.ipc.invoke('lock:setup', { password: 'correct-password-42' });
    await h.ipc.invoke('lock:unlock', { password: 'correct-password-42' });
    const added = await h.ipc.invoke('accounts:add', { label: 'Mail', url: 'https://mail.example' });
    if (!added.ok) throw new Error('setup failed');

    const win = new FakeWindow({ width: 1100, height: 750, title: 'M' });
    win.bounds = { x: 120, y: 90, width: 1100, height: 750 };
    h.registry.set(added.data.id, win);
    h.crashRecord.recordNow();
    await flush();

    // Simulate a kill: drop the window without a clean close notification.
    h.registry.delete(added.data.id);
    const result = await h.ipc.invoke('recovery:reopenLastSession', {});
    expect(result).toMatchObject({ ok: true, data: { opened: 1, focused: 0, skipped: 0 } });
    expect(h.openedAccounts[0]?.windowState).toMatchObject({ x: 120, y: 90, width: 1100, height: 750 });
    expect(h.ctx.fs.bytes.has(h.ctx.paths.lastSessionEncFile)).toBe(false);
  });

  it('ignore clears the record without opening anything', async () => {
    const h = makeIpcHarness();
    await h.ipc.invoke('lock:setup', { password: 'correct-password-42' });
    await h.ipc.invoke('lock:unlock', { password: 'correct-password-42' });
    const added = await h.ipc.invoke('accounts:add', { label: 'Mail', url: 'https://mail.example' });
    if (!added.ok) throw new Error('setup failed');
    const win = new FakeWindow({ width: 800, height: 600, title: 'M' });
    h.registry.set(added.data.id, win);
    h.crashRecord.recordNow();
    await flush();
    h.registry.delete(added.data.id);

    const result = await h.ipc.invoke('recovery:reopenLastSession', { ignore: true });
    expect(result).toMatchObject({ ok: true, data: { opened: 0 } });
    expect(h.openedAccounts).toEqual([]);
    expect(h.ctx.fs.bytes.has(h.ctx.paths.lastSessionEncFile)).toBe(false);
  });
});
