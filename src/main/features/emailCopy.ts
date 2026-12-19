import type { ClipboardPort } from '../platform/types.js';

/**
 * Copy-email service (plan Phase 18): explicit user action in the main
 * process; clears the clipboard after 30 s only if it still holds the
 * copied value. Clipboard contents are never logged.
 */
export interface Scheduler {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const systemScheduler: Scheduler = {
  setTimeout(fn, ms) {
    const timer = setTimeout(fn, ms);
    (timer as unknown as { unref?: () => void }).unref?.();
    return timer;
  },
  clearTimeout(handle) {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

export interface EmailCopyDeps {
  clipboard: ClipboardPort;
  scheduler?: Scheduler;
  timeoutMs?: number;
}

export class EmailCopyService {
  private timer: unknown = null;
  private pendingValue: string | null = null;

  constructor(private readonly deps: EmailCopyDeps) {}

  async copy(email: string): Promise<void> {
    const scheduler = this.deps.scheduler ?? systemScheduler;
    if (this.timer !== null) {
      scheduler.clearTimeout(this.timer);
      this.timer = null;
    }
    await this.deps.clipboard.writeText(email);
    this.pendingValue = email;
    const timeoutMs = this.deps.timeoutMs ?? 30_000;
    const expected = email;
    this.timer = scheduler.setTimeout(() => {
      void this.clearIfUnchanged(expected);
    }, timeoutMs);
  }

  private async clearIfUnchanged(expected?: string): Promise<void> {
    this.timer = null;
    const target = expected ?? this.pendingValue;
    if (expected === undefined) this.pendingValue = null;
    if (target === null) return;
    try {
      const current = await this.deps.clipboard.readText();
      if (current === target) {
        await this.deps.clipboard.writeText('');
        if (this.pendingValue === target) this.pendingValue = null;
      }
    } catch {
      // Clipboard unavailable at clear time: nothing to do, never log contents.
    }
  }
}
