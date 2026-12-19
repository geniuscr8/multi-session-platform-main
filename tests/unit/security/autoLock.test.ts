import { describe, expect, it } from 'vitest';
import { createAutoLock } from '../../../src/main/security/autoLock.js';
import { FakePower } from '../../helpers/fakes.js';

function make(overrides: { unlocked?: boolean; minutes?: number; lockOnSleep?: boolean } = {}) {
  const power = new FakePower();
  const state = { unlocked: overrides.unlocked ?? true, locks: 0, warnings: 0 };
  const autoLock = createAutoLock({
    power,
    isUnlocked: () => state.unlocked,
    lock: () => {
      state.locks += 1;
      state.unlocked = false;
      return Promise.resolve();
    },
    getConfig: () =>
      Promise.resolve({
        autoLockMinutes: overrides.minutes ?? 15,
        lockOnSleep: overrides.lockOnSleep ?? true,
      }),
    onWarning: () => {
      state.warnings += 1;
    },
  });
  return { power, state, autoLock };
}

describe('auto-lock (plan Phase 16)', () => {
  it('locks when idle reaches the threshold', async () => {
    const { power, state, autoLock } = make();
    power.idleSeconds = 15 * 60;
    await autoLock.checkNow();
    expect(state.locks).toBe(1);
  });

  it('does nothing below the threshold', async () => {
    const { power, state, autoLock } = make();
    power.idleSeconds = 60;
    await autoLock.checkNow();
    expect(state.locks).toBe(0);
  });

  it('warns once 60 seconds before the idle lock, then re-arms', async () => {
    const { power, state, autoLock } = make();
    power.idleSeconds = 15 * 60 - 30;
    await autoLock.checkNow();
    await autoLock.checkNow();
    expect(state.warnings).toBe(1);
    expect(state.locks).toBe(0);
    power.idleSeconds = 10;
    await autoLock.checkNow();
    power.idleSeconds = 15 * 60 - 30;
    await autoLock.checkNow();
    expect(state.warnings).toBe(2);
  });

  it('never locks when autoLockMinutes is 0 or already locked', async () => {
    const off = make({ minutes: 0 });
    off.power.idleSeconds = 999_999;
    await off.autoLock.checkNow();
    expect(off.state.locks).toBe(0);

    const locked = make({ unlocked: false });
    locked.power.idleSeconds = 999_999;
    await locked.autoLock.checkNow();
    expect(locked.state.locks).toBe(0);
  });

  it('locks on suspend only when lockOnSleep is enabled', async () => {
    const on = make({ lockOnSleep: true });
    on.autoLock.start();
    on.power.emitSuspend();
    await Promise.resolve();
    await Promise.resolve();
    expect(on.state.locks).toBe(1);
    on.autoLock.stop();

    const off = make({ lockOnSleep: false });
    off.autoLock.start();
    off.power.emitSuspend();
    await Promise.resolve();
    await Promise.resolve();
    expect(off.state.locks).toBe(0);
    off.autoLock.stop();
  });
});
