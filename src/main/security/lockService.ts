import { AppError } from '../../shared/errors.js';
import { writeAtomic } from '../accounts/atomicWrite.js';
import type { AuditHook } from '../ipc/handler.js';
import type { ClockPort, FileSystemPort, RandomSource } from '../platform/types.js';
import type { AppPaths } from '../system/paths.js';
import { appendSecurityEvent, readAndClearSecurityEvents } from '../system/securityEvents.js';
import type { RecoveryRegistry } from '../accounts/recovery.js';
import type { KeyCache } from './keyCache.js';
import type { LockStateMachine, LockStatus } from './lockState.js';
import { checkPasswordPolicy } from './masterPassword.js';
import {
  changePassword as journaledChangePassword,
  createKeyHeader,
  parseKeyHeader,
  serializeKeyHeader,
  unlockWithPassword,
  type KdfPort,
  type KeyHeader,
} from './masterKeyHeader.js';
import { canAttempt } from './rateLimit.js';

/**
 * Lock operations (plan Phase 16): setup, unlock with persisted backoff,
 * lock, and journaled password change. Audit goes through the Phase 19
 * hook seam; pre-unlock failures land in security-events.json first.
 */
export interface LockServiceDeps {
  fs: FileSystemPort;
  random: RandomSource;
  kdf: KdfPort;
  clock: ClockPort;
  paths: AppPaths;
  lockState: LockStateMachine;
  keyCache: KeyCache;
  recovery: RecoveryRegistry;
  audit: AuditHook;
  /**
   * Runs after cryptographic verification, with lock state already
   * flipped to unlocked (so guarded stores are reachable). If it
   * throws, the app re-locks and the error propagates.
   */
  onUnlocked?: (ark: Uint8Array) => Promise<void>;
  /** Runs after a successful setup (main switches setup → lock window). */
  onSetupCompleted?: () => void;
}

export interface LockService {
  status(): Promise<LockStatus>;
  setup(password: string): Promise<null>;
  unlock(password: string): Promise<null>;
  lock(): Promise<null>;
  changePassword(oldPassword: string, newPassword: string): Promise<null>;
}

export function createLockService(deps: LockServiceDeps): LockService {
  const { fs, paths, clock, lockState, recovery, audit } = deps;
  const headerDeps = { fs, random: deps.random, kdf: deps.kdf, clock, paths };

  async function loadHeader(): Promise<KeyHeader | null> {
    if (!(await fs.exists(paths.masterKeyHeaderFile))) return null;
    return parseKeyHeader(await fs.readText(paths.masterKeyHeaderFile));
  }

  async function persistHeader(header: KeyHeader): Promise<void> {
    await writeAtomic(fs, paths.masterKeyHeaderFile, serializeKeyHeader(header));
  }

  function enforceBackoff(header: KeyHeader): void {
    const nowMs = clock.now().getTime();
    const lastMs = header.lastFailureAt === null ? null : Date.parse(header.lastFailureAt);
    const verdict = canAttempt(header.failureCount, lastMs, nowMs);
    if (!verdict.allowed) throw new AppError('LOCK_RATE_LIMITED');
  }

  async function recordFailure(header: KeyHeader): Promise<KeyHeader> {
    const next: KeyHeader = {
      ...header,
      failureCount: header.failureCount + 1,
      lastFailureAt: clock.nowIso(),
    };
    await persistHeader(next);
    await appendSecurityEvent(fs, paths.securityEventsFile, {
      type: 'app.unlockFailed',
      at: clock.nowIso(),
    });
    return next;
  }

  async function importSecurityEvents(): Promise<void> {
    const events = await readAndClearSecurityEvents(fs, paths.securityEventsFile);
    for (const event of events) {
      audit.record(event.type, null, { at: event.at });
    }
  }

  return {
    async status() {
      const header = await loadHeader();
      const state = lockState.status();
      return {
        locked: state.locked,
        configured: header !== null,
        lastUnlockAt: state.lastUnlockAt,
        recoveryRequired: recovery.isRequired() || state.recoveryRequired,
      };
    },

    async setup(password) {
      if ((await loadHeader()) !== null) throw new AppError('LOCK_ALREADY_CONFIGURED');
      if (!checkPasswordPolicy(password).ok) throw new AppError('LOCK_PASSWORD_WEAK');
      const { header } = await createKeyHeader(password, headerDeps);
      await persistHeader(header);
      // FIRST_RUN → LOCKED (plan §7.0): setup does not auto-unlock.
      lockState.markConfigured();
      deps.onSetupCompleted?.();
      return null;
    },

    async unlock(password) {
      const header = await loadHeader();
      if (header === null) throw new AppError('LOCK_NOT_CONFIGURED');
      enforceBackoff(header);
      let ark: Uint8Array;
      try {
        ark = await unlockWithPassword(password, header, headerDeps);
      } catch {
        await recordFailure(header);
        throw new AppError('LOCK_WRONG_PASSWORD');
      }
      lockState.unlock(ark);
      try {
        await deps.onUnlocked?.(ark);
      } catch (error) {
        await lockState.lock();
        throw error;
      }
      if (header.failureCount !== 0 || header.lastFailureAt !== null) {
        await persistHeader({ ...header, failureCount: 0, lastFailureAt: null });
      }
      await importSecurityEvents();
      audit.record('app.unlock', null, {});
      return null;
    },

    async lock() {
      // Record before keys are zeroed so the encrypted audit can persist it.
      audit.record('app.lock', null, {});
      await lockState.lock();
      return null;
    },

    async changePassword(oldPassword, newPassword) {
      const header = await loadHeader();
      if (header === null) throw new AppError('LOCK_NOT_CONFIGURED');
      enforceBackoff(header);
      if (!checkPasswordPolicy(newPassword).ok) throw new AppError('LOCK_PASSWORD_WEAK');
      let next: KeyHeader;
      try {
        next = await journaledChangePassword(oldPassword, newPassword, header, headerDeps);
      } catch (error) {
        if (error instanceof AppError && error.code === 'LOCK_WRONG_PASSWORD') {
          await recordFailure(header);
        }
        throw error;
      }
      await persistHeader({ ...next, failureCount: 0, lastFailureAt: null });
      audit.record('lock.passwordChanged', null, {});
      return null;
    },
  };
}
