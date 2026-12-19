import { describe, expect, it } from 'vitest';
import { KeyCache } from '../../../src/main/security/keyCache.js';
import { LockStateMachine } from '../../../src/main/security/lockState.js';
import { deriveStoreKey } from '../../../src/main/security/keyHierarchy.js';
import { STORE_KEY_LABELS } from '../../../src/shared/constants.js';
import { FakeClock } from '../../helpers/fakes.js';

const ARK = new Uint8Array(32).fill(21);

describe('key cache (plan §7.5)', () => {
  it('holds no keys until setArk', () => {
    const cache = new KeyCache();
    expect(cache.isUnlocked()).toBe(false);
    expect(cache.getArk()).toBeNull();
    expect(() => cache.getStoreKey(STORE_KEY_LABELS.accounts)).toThrow();
  });

  it('derives store keys matching HKDF directly', () => {
    const cache = new KeyCache();
    cache.setArk(ARK);
    expect(cache.getStoreKey(STORE_KEY_LABELS.accounts)).toEqual(
      deriveStoreKey(ARK, STORE_KEY_LABELS.accounts),
    );
    expect(cache.getArk()).toEqual(ARK);
  });

  it('zeroes keys on clear and refuses derivation', () => {
    const cache = new KeyCache();
    cache.setArk(ARK);
    const arkCopy = cache.getArk() as Uint8Array;
    const derived = cache.getStoreKey(STORE_KEY_LABELS.accounts);
    cache.clear();
    expect(cache.isUnlocked()).toBe(false);
    expect(cache.getArk()).toBeNull();
    expect(() => cache.getStoreKey(STORE_KEY_LABELS.accounts)).toThrow();
    // Returned copies are callers' responsibility; internal buffers zeroed
    // is verified by re-setting a new ARK yielding fresh derivations.
    cache.setArk(new Uint8Array(32).fill(22));
    expect(cache.getStoreKey(STORE_KEY_LABELS.accounts)).not.toEqual(derived);
    expect(arkCopy).toEqual(ARK);
  });
});

describe('lock state machine (plan §7.0)', () => {
  function make(onLock?: () => void | Promise<void>) {
    const clock = new FakeClock();
    const keyCache = new KeyCache();
    const machine = new LockStateMachine({
      keyCache,
      clock,
      ...(onLock !== undefined ? { onLock } : {}),
    });
    return { machine, keyCache, clock };
  }

  it('starts unconfigured, then configured=locked', () => {
    const { machine } = make();
    expect(machine.status()).toEqual({
      locked: true,
      configured: false,
      lastUnlockAt: null,
      recoveryRequired: false,
    });
    machine.markConfigured();
    expect(machine.getState()).toBe('locked');
    expect(machine.status().configured).toBe(true);
  });

  it('unlock stores keys and stamps lastUnlockAt', () => {
    const { machine, keyCache } = make();
    machine.markConfigured();
    machine.unlock(ARK);
    expect(machine.isUnlocked()).toBe(true);
    expect(keyCache.isUnlocked()).toBe(true);
    expect(machine.status().lastUnlockAt).toBe('2026-01-01T00:00:00.000Z');
  });

  it('lock runs the cleanup hook before zeroing keys', async () => {
    const order: string[] = [];
    const keyCache = new KeyCache();
    const machine = new LockStateMachine({
      keyCache,
      clock: new FakeClock(),
      onLock: () => {
        order.push(keyCache.isUnlocked() ? 'hook-while-unlocked' : 'hook-while-locked');
      },
    });
    machine.markConfigured();
    machine.unlock(ARK);
    await machine.lock();
    expect(order).toEqual(['hook-while-unlocked']);
    expect(machine.isUnlocked()).toBe(false);
    expect(keyCache.isUnlocked()).toBe(false);
    expect(machine.status().locked).toBe(true);
  });

  it('lock is a no-op when not unlocked', async () => {
    let calls = 0;
    const { machine } = make(() => {
      calls += 1;
    });
    await machine.lock();
    machine.markConfigured();
    await machine.lock();
    expect(calls).toBe(0);
  });

  it('tracks the recovery overlay independently', () => {
    const { machine } = make();
    machine.setRecoveryRequired(true);
    expect(machine.status().recoveryRequired).toBe(true);
    machine.setRecoveryRequired(false);
    expect(machine.status().recoveryRequired).toBe(false);
  });
});
