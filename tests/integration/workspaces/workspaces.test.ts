import { describe, expect, it } from 'vitest';
import { createAccountsStore } from '../../../src/main/accounts/store.js';
import {
  WorkspaceService,
  createWorkspaceStore,
} from '../../../src/main/features/workspaces.js';
import { WindowRegistry } from '../../../src/main/windows/registry.js';
import { FakeWindow } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';

function makeService(ctx: ReturnType<typeof makeStorageContext>) {
  const accounts = createAccountsStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
  });
  const store = createWorkspaceStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
  });
  const registry = new WindowRegistry();
  const opened: string[] = [];
  const service = new WorkspaceService({
    store: () => store,
    registry,
    getAccount: (id) => accounts.get(id),
    openAccount: (account) => {
      opened.push(account.id);
      return account.id;
    },
    audit: { record: () => undefined },
    clock: ctx.clock,
    random: ctx.random,
    sleep: () => Promise.resolve(),
  });
  return { accounts, store, registry, opened, service };
}

describe('workspaces (plan Phase 21)', () => {
  it('rejects saving with no windows open', async () => {
    const ctx = makeStorageContext();
    const { service } = makeService(ctx);
    await expect(service.saveCurrent('Work morning')).rejects.toMatchObject({
      code: 'WORKSPACE_EMPTY',
    });
  });

  it('captures live geometry and reopens with staggered geometry, skipping missing', async () => {
    const ctx = makeStorageContext();
    const { accounts, registry, opened, service } = makeService(ctx);
    const a = await accounts.add({ label: 'Aaa', url: 'https://a.example' });
    const b = await accounts.add({ label: 'Bbb', url: 'https://b.example' });

    const winA = new FakeWindow({ width: 900, height: 700, title: 'A' });
    winA.bounds = { x: 10, y: 20, width: 900, height: 700 };
    const winB = new FakeWindow({ width: 800, height: 600, title: 'B' });
    winB.bounds = { x: 950, y: 20, width: 800, height: 600 };
    winB.maximized = true;
    registry.set(a.id, winA);
    registry.set(b.id, winB);

    const saved = await service.saveCurrent('Work morning');
    expect(saved.slots).toHaveLength(2);
    expect(saved.slots[0]).toMatchObject({ accountId: a.id, x: 10, width: 900 });
    expect(saved.slots[1]?.maximized).toBe(true);

    // Close A, focus-path for B, delete nothing: reopen focuses B, opens A.
    winA.close();
    const result = await service.open(saved.id);
    expect(result).toEqual({ opened: 1, focused: 1, skipped: 0 });
    expect(opened).toEqual([a.id]);

    // Deleting an account makes its slot skipped on the next open.
    await accounts.remove(b.id);
    winB.close();
    const second = await service.open(saved.id);
    expect(second.skipped).toBe(1);
  });

  it('persists across store instances and removes without closing windows', async () => {
    const ctx = makeStorageContext();
    const first = makeService(ctx);
    const a = await first.accounts.add({ label: 'Aaa', url: 'https://a.example' });
    const win = new FakeWindow({ width: 800, height: 600, title: 'A' });
    first.registry.set(a.id, win);
    const saved = await first.service.saveCurrent('Set');

    const second = makeService(ctx);
    expect((await second.service.list()).map((w) => w.label)).toEqual(['Set']);
    await second.service.remove(saved.id);
    expect(await second.service.list()).toEqual([]);
    expect(win.closed).toBe(false);
  });

  it('renames via update and validates slots', async () => {
    const ctx = makeStorageContext();
    const w = makeService(ctx);
    const a = await w.accounts.add({ label: 'Aaa', url: 'https://a.example' });
    const win = new FakeWindow({ width: 800, height: 600, title: 'A' });
    w.registry.set(a.id, win);
    const saved = await w.service.saveCurrent('Old');
    const renamed = await w.service.update(saved.id, { label: 'New name' });
    expect(renamed.label).toBe('New name');
    await expect(
      w.service.update(saved.id, { slots: [{ accountId: 'x' } as never] }),
    ).rejects.toMatchObject({ code: 'IPC_PAYLOAD_INVALID' });
  });
});
