import { describe, expect, it } from 'vitest';
import { makeIpcHarness } from '../../helpers/ipc.js';

describe('settings hotkeys via IPC (plan Phase 12)', () => {
  it('rebinds immediately and the old combination stops working', async () => {
    const h = makeIpcHarness();
    h.hotkeyManager.registerAll({ openDashboard: 'Control+Alt+M', openPalette: 'Control+Alt+K' });

    const result = await h.ipc.invoke('settings:set', {
      patch: { hotkeys: { openDashboard: 'Control+Shift+Alt+M', openPalette: 'Control+Alt+K' } },
    });
    expect(result.ok).toBe(true);
    expect(h.hotkeyPort.isRegistered('Control+Shift+Alt+M')).toBe(true);
    expect(h.hotkeyPort.isRegistered('Control+Alt+M')).toBe(false);
    expect(h.hotkeyManager.getBindings()?.openDashboard).toBe('Control+Shift+Alt+M');

    h.hotkeyPort.emit('Control+Shift+Alt+M');
    expect(h.hotkeyCalls.dashboard).toBe(1);
  });

  it('rejects duplicate bindings and keeps the previous config', async () => {
    const h = makeIpcHarness();
    h.hotkeyManager.registerAll({ openDashboard: 'Control+Alt+M', openPalette: 'Control+Alt+K' });
    const result = await h.ipc.invoke('settings:set', {
      patch: { hotkeys: { openDashboard: 'Control+Alt+K', openPalette: 'Control+Alt+K' } },
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'CONFIG_VALUE_INVALID' } });
    const current = await h.ipc.invoke('settings:get', {});
    expect(current.ok && current.data.hotkeys.openDashboard).toBe('Control+Alt+M');
  });

  it('rolls back config and bindings when registration fails', async () => {
    const h = makeIpcHarness();
    h.hotkeyManager.registerAll({ openDashboard: 'Control+Alt+M', openPalette: 'Control+Alt+K' });
    h.hotkeyPort.taken.add('Control+Alt+X');

    const result = await h.ipc.invoke('settings:set', {
      patch: { hotkeys: { openDashboard: 'Control+Alt+X', openPalette: 'Control+Alt+K' } },
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'CONFIG_VALUE_INVALID' } });

    const current = await h.ipc.invoke('settings:get', {});
    expect(current.ok && current.data.hotkeys.openDashboard).toBe('Control+Alt+M');
    expect(h.hotkeyPort.isRegistered('Control+Alt+M')).toBe(true);
    expect(h.hotkeyManager.getBindings()?.openDashboard).toBe('Control+Alt+M');
  });

  it('rejects a bare key without a modifier', async () => {
    const h = makeIpcHarness();
    const result = await h.ipc.invoke('settings:set', {
      patch: { hotkeys: { openDashboard: 'M', openPalette: 'Control+Alt+K' } },
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'CONFIG_VALUE_INVALID' } });
  });
});
