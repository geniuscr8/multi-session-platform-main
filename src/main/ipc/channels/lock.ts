import type { LockService } from '../../security/lockService.js';
import type { HandleFn } from '../handler.js';

/** Lock channels (plan Phase 16): status, setup, unlock, lock, change. */
export function registerLockChannels(
  handle: HandleFn,
  deps: { lock: LockService },
): void {
  handle('lock:status', () => deps.lock.status());
  handle('lock:setup', ({ password }) => deps.lock.setup(password));
  handle('lock:unlock', ({ password }) => deps.lock.unlock(password));
  handle('lock:lock', () => deps.lock.lock());
  handle('lock:changePassword', ({ oldPassword, newPassword }) =>
    deps.lock.changePassword(oldPassword, newPassword),
  );
}
