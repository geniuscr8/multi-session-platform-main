import type { PowerPort } from '../platform/types.js';

/**
 * Idle/sleep auto-lock (plan Phase 16): polls system idle time, warns
 * once 60 s before an idle lock, and locks on suspend when enabled.
 * The warning hook is wired to notifications by the tray phase (14).
 */
export interface AutoLockConfig {
  autoLockMinutes: number;
  lockOnSleep: boolean;
}

export interface AutoLockDeps {
  power: PowerPort;
  isUnlocked: () => boolean;
  lock: () => Promise<void>;
  getConfig: () => Promise<AutoLockConfig>;
  onWarning?: () => void;
  pollMs?: number;
}

export interface AutoLock {
  start(): void;
  stop(): void;
  /** One poll cycle (tests). */
  checkNow(): Promise<void>;
}

const WARNING_LEAD_SECONDS = 60;
const DEFAULT_POLL_MS = 30_000;

export function createAutoLock(deps: AutoLockDeps): AutoLock {
  let timer: ReturnType<typeof setInterval> | null = null;
  let warned = false;
  let subscribed = false;

  async function checkNow(): Promise<void> {
    if (!deps.isUnlocked()) {
      warned = false;
      return;
    }
    let config: AutoLockConfig;
    try {
      config = await deps.getConfig();
    } catch {
      return;
    }
    if (config.autoLockMinutes <= 0) {
      warned = false;
      return;
    }
    const threshold = config.autoLockMinutes * 60;
    const idle = deps.power.getIdleTimeSeconds();
    if (idle >= threshold) {
      warned = false;
      await deps.lock();
      return;
    }
    if (idle >= threshold - WARNING_LEAD_SECONDS && !warned) {
      warned = true;
      deps.onWarning?.();
      return;
    }
    if (idle < threshold - WARNING_LEAD_SECONDS) {
      warned = false;
    }
  }

  return {
    start() {
      if (timer !== null) return;
      if (!subscribed) {
        subscribed = true;
        deps.power.onSuspend(() => {
          void (async () => {
            if (!deps.isUnlocked()) return;
            const config = await deps.getConfig().catch(() => null);
            if (config?.lockOnSleep === true) await deps.lock();
          })();
        });
      }
      void checkNow();
      timer = setInterval(() => {
        void checkNow();
      }, deps.pollMs ?? DEFAULT_POLL_MS);
      // Do not keep the process alive solely for the poll timer.
      (timer as unknown as { unref?: () => void }).unref?.();
    },
    stop() {
      if (timer !== null) clearInterval(timer);
      timer = null;
    },
    checkNow,
  };
}
