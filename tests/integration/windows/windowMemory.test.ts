import { describe, expect, it } from 'vitest';
import { createAccountsStore } from '../../../src/main/accounts/store.js';
import { openAccountWindow } from '../../../src/main/windows/account.js';
import { WindowRegistry } from '../../../src/main/windows/registry.js';
import { defaultConfig } from '../../../src/shared/types.js';
import type { ScreenPort, ShellPort } from '../../../src/main/platform/types.js';
import { FakeWindowFactory } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';

const screen: ScreenPort = {
  getAllDisplays: () => [{ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }],
  getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }),
  getCursorScreenPoint: () => ({ x: 10, y: 10 }),
};

describe('window geometry restore (plan Phase 13)', () => {
  it('restores saved bounds, maximized state, and zoom after load', async () => {
    const ctx = makeStorageContext();
    const store = createAccountsStore({
      fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
      recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
    });
    const account = await store.add({ label: 'Aaa', url: 'https://a.example' });
    await store.update(account.id, {
      windowState: { x: 500, y: 300, width: 1100, height: 760, maximized: true, zoomLevel: 2 },
    });
    const updated = await store.get(account.id);

    const windowFactory = new FakeWindowFactory();
    const registry = new WindowRegistry();
    const shell: ShellPort = { openExternal: () => Promise.resolve(), openPath: () => Promise.resolve() };
    openAccountWindow(updated, {
      windowFactory, registry, logger: ctx.logger, shell, config: defaultConfig(), screen,
    });

    const win = windowFactory.created[0];
    expect(win?.options).toMatchObject({ x: 500, y: 300, width: 1100, height: 760 });
    expect(win?.maximized).toBe(true);
    win?.emitDidFinishLoad();
    expect(win?.zoom).toBe(2);
  });

  it('clamps a saved position from an unplugged monitor onto the primary', async () => {
    const ctx = makeStorageContext();
    const store = createAccountsStore({
      fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
      recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
    });
    const account = await store.add({ label: 'Aaa', url: 'https://a.example' });
    await store.update(account.id, {
      windowState: { x: 5000, y: 4000, width: 1200, height: 820, maximized: false, zoomLevel: 0 },
    });
    const updated = await store.get(account.id);
    const windowFactory = new FakeWindowFactory();
    const registry = new WindowRegistry();
    const shell: ShellPort = { openExternal: () => Promise.resolve(), openPath: () => Promise.resolve() };
    openAccountWindow(updated, {
      windowFactory, registry, logger: ctx.logger, shell, config: defaultConfig(), screen,
    });
    const options = windowFactory.created[0]?.options;
    expect(options?.x).toBeGreaterThanOrEqual(0);
    expect((options?.x ?? 0) + (options?.width ?? 0)).toBeLessThanOrEqual(1920);
  });
});
