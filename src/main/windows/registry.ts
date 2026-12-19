import type { WindowHandle } from '../platform/types.js';

/** Open-window registry keyed by account ID (plan Phase 6). */
export class WindowRegistry {
  private readonly windows = new Map<string, WindowHandle>();
  private readonly listeners = new Set<() => void>();

  /** Notify on open/close (crash-record snapshots, tray refresh). */
  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  private notify(): void {
    for (const cb of this.listeners) cb();
  }

  get(id: string): WindowHandle | undefined {
    return this.windows.get(id);
  }

  set(id: string, win: WindowHandle): void {
    this.windows.set(id, win);
    win.onClosed(() => {
      if (this.windows.get(id) === win) {
        this.windows.delete(id);
        this.notify();
      }
    });
    this.notify();
  }

  delete(id: string): void {
    this.windows.delete(id);
  }

  list(): string[] {
    return [...this.windows.keys()];
  }

  size(): number {
    return this.windows.size;
  }

  closeAll(): void {
    for (const win of [...this.windows.values()]) {
      if (!win.isDestroyed()) win.close();
    }
    this.windows.clear();
    this.notify();
  }
}
