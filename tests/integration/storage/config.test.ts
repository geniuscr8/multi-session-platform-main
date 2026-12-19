import { describe, expect, it } from 'vitest';
import { createConfigStore } from '../../../src/main/accounts/configStore.js';
import { defaultConfig } from '../../../src/shared/types.js';
import { makeStorageContext } from '../../helpers/storage.js';

function makeStore(ctx: ReturnType<typeof makeStorageContext>) {
  return createConfigStore({
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    recovery: ctx.recovery,
    paths: ctx.paths,
  });
}

describe('config store (plan §7.8)', () => {
  it('returns defaults on first run', async () => {
    const ctx = makeStorageContext();
    expect(await makeStore(ctx).get()).toEqual(defaultConfig());
  });

  it('drops unknown keys on load and fills missing keys from defaults', async () => {
    const ctx = makeStorageContext();
    await ctx.fs.writeText(
      ctx.paths.configFile,
      JSON.stringify({ theme: 'light', legacyThing: 'drop-me' }),
    );
    const config = await makeStore(ctx).get();
    expect(config.theme).toBe('light');
    expect(config).not.toHaveProperty('legacyThing');
    expect(config.autoLockMinutes).toBe(defaultConfig().autoLockMinutes);
  });

  it('rejects autoLockMinutes 999 with CONFIG_VALUE_INVALID and leaves the file unchanged', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    await store.set({ autoLockMinutes: 30 });
    const before = ctx.fs.files.get(ctx.paths.configFile);
    await expect(store.set({ autoLockMinutes: 999 })).rejects.toMatchObject({
      code: 'CONFIG_VALUE_INVALID',
    });
    expect(ctx.fs.files.get(ctx.paths.configFile)).toBe(before);
  });

  it('rejects enabling telemetry', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    await expect(store.set({ telemetryEnabled: true } as never)).rejects.toMatchObject({
      code: 'CONFIG_VALUE_INVALID',
    });
  });

  it('reset restores defaults', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    await store.set({ theme: 'light', autoLockMinutes: 60 });
    expect((await store.reset()).theme).toBe('dark');
    expect((await store.get()).autoLockMinutes).toBe(15);
  });
});
