import { describe, expect, it } from 'vitest';
import { defaultConfig } from '../../../src/shared/types.js';
import { makeIpcHarness } from '../../helpers/ipc.js';

describe('settings IPC channels (plan Phase 4)', () => {
  it('returns defaults', async () => {
    const { ipc } = makeIpcHarness();
    const result = await ipc.invoke('settings:get', {});
    expect(result).toEqual({ ok: true, data: defaultConfig() });
  });

  it('applies a valid patch', async () => {
    const { ipc } = makeIpcHarness();
    const result = await ipc.invoke('settings:set', { patch: { theme: 'light' } });
    expect(result.ok && result.data.theme).toBe('light');
  });

  it('rejects invalid values and applies nothing', async () => {
    const { ipc } = makeIpcHarness();
    const result = await ipc.invoke('settings:set', { patch: { autoLockMinutes: 999 } });
    expect(result).toMatchObject({ ok: false, error: { code: 'CONFIG_VALUE_INVALID' } });
    const current = await ipc.invoke('settings:get', {});
    expect(current.ok && current.data.autoLockMinutes).toBe(15);
  });

  it('resets to defaults', async () => {
    const { ipc } = makeIpcHarness();
    await ipc.invoke('settings:set', { patch: { theme: 'light' } });
    const result = await ipc.invoke('settings:reset', {});
    expect(result.ok && result.data.theme).toBe('dark');
  });

  it('records a settings.change audit hook with only a count', async () => {
    const { ipc, audit } = makeIpcHarness();
    await ipc.invoke('settings:set', { patch: { theme: 'light', fontSize: 'lg' } });
    const call = audit.calls.find((c) => c.type === 'settings.change');
    expect(call).toBeDefined();
    expect(call?.subjectId).toBeNull();
    expect(call?.detail).toEqual({ count: 2 });
  });
});
