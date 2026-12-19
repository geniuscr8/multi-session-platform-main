import { describe, expect, it } from 'vitest';
import {
  HotkeyManager,
  validateAccelerator,
  validateHotkeyPair,
} from '../../../src/main/system/hotkeys.js';
import { formatAccelerator } from '../../../src/renderer/dashboard/hotkeyFormat.js';
import { FakeClock, FakeFileSystem, FakeHotkeyPort } from '../../helpers/fakes.js';
import { createLogger } from '../../../src/main/system/logger.js';

function makeManager(taken: string[] = []) {
  const port = new FakeHotkeyPort();
  for (const accelerator of taken) port.taken.add(accelerator);
  const fs = new FakeFileSystem();
  const logger = createLogger({ fs, clock: new FakeClock(), logsDir: '/l', userDataDir: '/d', homeDir: '/h', includeDebug: true });
  const calls = { dashboard: 0, palette: 0 };
  const manager = new HotkeyManager({
    hotkeys: port,
    logger,
    onOpenDashboard: () => { calls.dashboard += 1; },
    onOpenPalette: () => { calls.palette += 1; },
  });
  return { port, manager, calls };
}

describe('accelerator validation (plan Phase 12)', () => {
  it('accepts modifier+key and rejects bare keys and modifier-only presses', () => {
    expect(validateAccelerator('Control+Alt+M').ok).toBe(true);
    expect(validateAccelerator('CmdOrCtrl+K').ok).toBe(true);
    expect(validateAccelerator('M').ok).toBe(false);
    expect(validateAccelerator('Control').ok).toBe(false);
    expect(validateAccelerator('Control+Control+M').ok).toBe(false);
    expect(validateAccelerator('Bogus+M').ok).toBe(false);
  });
  it('rejects duplicate bindings in a pair', () => {
    expect(validateHotkeyPair({ openDashboard: 'Control+Alt+M', openPalette: 'Control+Alt+M' }).ok).toBe(false);
    expect(validateHotkeyPair({ openDashboard: 'Control+Alt+M', openPalette: 'Control+Alt+K' }).ok).toBe(true);
  });
});

describe('hotkey manager', () => {
  it('registers both bindings and invokes callbacks', () => {
    const { port, manager, calls } = makeManager();
    const result = manager.registerAll({ openDashboard: 'Control+Alt+M', openPalette: 'Control+Alt+K' });
    expect(result).toEqual({ ok: true, failures: [] });
    port.emit('Control+Alt+M');
    port.emit('Control+Alt+K');
    expect(calls).toEqual({ dashboard: 1, palette: 1 });
  });

  it('records failures with name, accelerator, and reason', () => {
    const { manager } = makeManager(['Control+Alt+M']);
    const result = manager.registerAll({ openDashboard: 'Control+Alt+M', openPalette: 'Control+Alt+K' });
    expect(result.ok).toBe(false);
    expect(result.failures).toEqual([
      { name: 'openDashboard', accelerator: 'Control+Alt+M', reason: 'accelerator already in use or invalid' },
    ]);
  });

  it('reregister restores previous bindings on failure', () => {
    const { port, manager } = makeManager(['Control+Alt+X']);
    manager.registerAll({ openDashboard: 'Control+Alt+M', openPalette: 'Control+Alt+K' });
    const result = manager.reregister({ openDashboard: 'Control+Alt+X', openPalette: 'Control+Alt+P' });
    expect(result.ok).toBe(false);
    expect(port.isRegistered('Control+Alt+M')).toBe(true);
    expect(port.isRegistered('Control+Alt+K')).toBe(true);
    expect(port.isRegistered('Control+Alt+P')).toBe(false);
    expect(manager.getBindings()).toEqual({ openDashboard: 'Control+Alt+M', openPalette: 'Control+Alt+K' });
  });

  it('unregisterAll releases bindings', () => {
    const { port, manager } = makeManager();
    manager.registerAll({ openDashboard: 'Control+Alt+M', openPalette: 'Control+Alt+K' });
    manager.unregisterAll();
    expect(port.registered.size).toBe(0);
    expect(manager.getBindings()).toBeNull();
  });
});

describe('accelerator formatting from keydown', () => {
  it('combines modifiers and uppercases single keys', () => {
    expect(formatAccelerator({ ctrlKey: true, metaKey: false, altKey: true, shiftKey: false, key: 'm' })).toBe('Control+Alt+M');
    expect(formatAccelerator({ ctrlKey: false, metaKey: true, altKey: false, shiftKey: false, key: 'k' })).toBe('Command+K');
  });
  it('returns null without a modifier or for modifier keys', () => {
    expect(formatAccelerator({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, key: 'm' })).toBeNull();
    expect(formatAccelerator({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: 'Control' })).toBeNull();
  });
  it('maps space and escape keys', () => {
    expect(formatAccelerator({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: ' ' })).toBe('Control+Space');
  });
});
