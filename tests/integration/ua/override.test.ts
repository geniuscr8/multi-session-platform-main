import { describe, expect, it } from 'vitest';
import { createAccountsStore } from '../../../src/main/accounts/store.js';
import { openAccountWindow } from '../../../src/main/windows/account.js';
import { WindowRegistry } from '../../../src/main/windows/registry.js';
import { userAgentPresets } from '../../../src/main/features/userAgent.js';
import { defaultConfig } from '../../../src/shared/types.js';
import type { ShellPort } from '../../../src/main/platform/types.js';
import { FakeWindowFactory } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';

async function setup(customUa: string | null) {
  const ctx = makeStorageContext();
  const store = createAccountsStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
  });
  const account = await store.add({ label: 'Aaa', url: 'https://a.example' });
  if (customUa !== null) {
    await store.update(account.id, { userAgent: customUa });
  }
  const updated = await store.get(account.id);
  const windowFactory = new FakeWindowFactory();
  const registry = new WindowRegistry();
  const shell: ShellPort = { openExternal: () => Promise.resolve(), openPath: () => Promise.resolve() };
  return { ctx, account: updated, windowFactory, registry, shell };
}

describe('per-account user agent (plan Phase 9)', () => {
  it('applies the custom UA exactly to the account window', async () => {
    const custom = 'Mozilla/5.0 (X11; Linux x86_64) CustomBrowser/2.0';
    const { ctx, account, windowFactory, registry, shell } = await setup(custom);
    openAccountWindow(account, {
      windowFactory, registry, logger: ctx.logger, shell, config: defaultConfig(),
    });
    expect(windowFactory.created[0]?.fakeContents.userAgent).toBe(custom);
  });

  it('falls back to the chrome-win preset without an override', async () => {
    const { ctx, account, windowFactory, registry, shell } = await setup(null);
    openAccountWindow(account, {
      windowFactory, registry, logger: ctx.logger, shell, config: defaultConfig(),
    });
    const applied = windowFactory.created[0]?.fakeContents.userAgent ?? '';
    expect(applied).toContain('Chrome/');
    expect(applied).toContain('Windows NT 10.0');
    expect(applied).toBe(userAgentPresets()['chrome-win']);
  });

  it('rejects control characters in a custom UA at the store layer', async () => {
    const ctx = makeStorageContext();
    const store = createAccountsStore({
      fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
      recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
    });
    const account = await store.add({ label: 'Aaa', url: 'https://a.example' });
    await expect(
      store.update(account.id, { userAgent: 'Mozilla/5.0\u0000evil' }),
    ).rejects.toMatchObject({ code: 'IPC_PAYLOAD_INVALID' });
  });
});
