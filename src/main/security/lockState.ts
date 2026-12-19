import type { ClockPort } from '../platform/types.js';
import type { KeyCache } from './keyCache.js';

/**
 * Centralized lock state (plan §7.0): UI may request transitions but may
 * not mutate lock state directly. Lock is atomic: the caller's onLock
 * hook closes account windows and cancels background work FIRST, then
 * keys are zeroed and the state flips to locked.
 */
export type LockStateName = 'unconfigured' | 'locked' | 'unlocked';

export interface LockStatus {
  locked: boolean;
  configured: boolean;
  lastUnlockAt: string | null;
  recoveryRequired: boolean;
}

export interface LockStateDeps {
  keyCache: KeyCache;
  clock: ClockPort;
  onLock?: () => void | Promise<void>;
}

export class LockStateMachine {
  private state: LockStateName = 'unconfigured';
  private lastUnlockAt: string | null = null;
  private recoveryRequiredFlag = false;

  constructor(private readonly deps: LockStateDeps) {}

  getState(): LockStateName {
    return this.state;
  }

  isUnlocked(): boolean {
    return this.state === 'unlocked';
  }

  isConfigured(): boolean {
    return this.state !== 'unconfigured';
  }

  setRecoveryRequired(required: boolean): void {
    this.recoveryRequiredFlag = required;
  }

  status(): LockStatus {
    return {
      locked: this.state !== 'unlocked',
      configured: this.isConfigured(),
      lastUnlockAt: this.lastUnlockAt,
      recoveryRequired: this.recoveryRequiredFlag,
    };
  }

  /** Setup completed (plan FIRST_RUN → LOCKED). */
  markConfigured(): void {
    if (this.state === 'unconfigured') this.state = 'locked';
  }

  unlock(ark: Uint8Array): void {
    this.deps.keyCache.setArk(ark);
    this.state = 'unlocked';
    this.lastUnlockAt = this.deps.clock.nowIso();
  }

  async lock(): Promise<void> {
    if (this.state !== 'unlocked') return;
    await this.deps.onLock?.();
    this.deps.keyCache.clear();
    this.state = this.isConfigured() ? 'locked' : 'unconfigured';
  }
}
