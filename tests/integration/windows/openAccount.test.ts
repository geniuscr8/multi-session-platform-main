import { describe, expect, it } from 'vitest';
import { createAccountsStore } from '../../../src/main/accounts/store.js';
import { openAccountWindow } from '../../../src/main/windows/account.js';
import { WindowRegistry } from '../../../src/main/windows/registry.js';
import { defaultConfig } from '../../../src/shared/types.js';
import type { ShellPort } from '../../../src/main/platform/types.js';
import { FakeWindowFactory } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';

async function setup() {
  const ctx = makeStorageContext();
  const store = createAccountsStore({
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    recovery: ctx.recovery,
    paths: ctx.paths,
    random: ctx.random,
  });
  const account = await store.add({ label: 'Aaa', url: 'https://a.example' });
  const windowFactory = new FakeWindowFactory();
  const registry = new WindowRegistry();
  const shell: ShellPort = { openExternal: () => Promise.resolve(), openPath: () => Promise.resolve() };
  return { ctx, account, windowFactory, registry, shell };
}

describe('account windows (plan Phase 6)', () => {
  it('opens on the account partition with no preload and the resolved UA', async () => {
    const { ctx, account, windowFactory, registry, shell } = await setup();
    const opened: string[] = [];
    const id = openAccountWindow(account, {
      windowFactory,
      registry,
      logger: ctx.logger,
      shell,
      config: defaultConfig(),
      onOpened: (accountId) => opened.push(accountId),
    });
    expect(id).toBe(account.id);
    const win = windowFactory.created[0];
    expect(win?.options.partition).toBe(`persist:${account.partitionKey}`);
    expect(win?.options.preloadPath).toBeUndefined();
    expect(win?.fakeContents.userAgent).toContain('Mozilla/5.0');
    expect(win?.loadedUrl).toBe(account.url);
    expect(opened).toEqual([account.id]);
    expect(registry.list()).toEqual([account.id]);
  });

  it('focuses an already-open account instead of duplicating it', async () => {
    const { ctx, account, windowFactory, registry, shell } = await setup();
    const deps = { windowFactory, registry, logger: ctx.logger, shell, config: defaultConfig() };
    openAccountWindow(account, deps);
    openAccountWindow(account, deps);
    expect(windowFactory.created).toHaveLength(1);
    expect(windowFactory.created[0]?.focused).toBe(true);
  });

  it('removes the account from the registry when its window closes', async () => {
    const { ctx, account, windowFactory, registry, shell } = await setup();
    openAccountWindow(account, {
      windowFactory,
      registry,
      logger: ctx.logger,
      shell,
      config: defaultConfig(),
    });
    windowFactory.created[0]?.close();
    expect(registry.list()).toEqual([]);
  });
});
