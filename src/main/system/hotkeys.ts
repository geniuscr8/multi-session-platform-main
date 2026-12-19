import type { Config } from '../../shared/types.js';
import type { HotkeyPort } from '../platform/types.js';
import type { Logger } from './logger.js';

/**
 * Global hotkeys (plan Phase 12): system-wide shortcuts to open the
 * dashboard and the command palette, rebindable in Settings. Registration
 * failures are recorded with name, accelerator, and reason.
 */
export type HotkeyName = keyof Config['hotkeys'];

export interface HotkeyFailure {
  name: HotkeyName;
  accelerator: string;
  reason: string;
}

export interface RegisterResult {
  ok: boolean;
  failures: HotkeyFailure[];
}

export interface HotkeyManagerDeps {
  hotkeys: HotkeyPort;
  logger: Logger;
  onOpenDashboard: () => void;
  onOpenPalette: () => void;
}

const MODIFIERS: ReadonlySet<string> = new Set([
  'control',
  'ctrl',
  'command',
  'cmd',
  'cmdorctrl',
  'commandorcontrol',
  'alt',
  'option',
  'shift',
  'super',
  'meta',
]);

export function validateAccelerator(accelerator: string): { ok: true } | { ok: false; reason: string } {
  const parts = accelerator.split('+').map((p) => p.trim()).filter((p) => p !== '');
  if (parts.length < 2) return { ok: false, reason: 'An accelerator needs a modifier and a key' };
  const modifiers = parts.slice(0, -1);
  const key = parts[parts.length - 1] as string;
  if (!modifiers.every((m) => MODIFIERS.has(m.toLowerCase()))) {
    return { ok: false, reason: 'Unknown modifier' };
  }
  if (MODIFIERS.has(key.toLowerCase())) {
    return { ok: false, reason: 'A modifier alone is not a shortcut' };
  }
  const seen = new Set(modifiers.map((m) => m.toLowerCase()));
  if (seen.size !== modifiers.length) return { ok: false, reason: 'Duplicate modifier' };
  return { ok: true };
}

export function validateHotkeyPair(
  hotkeys: Config['hotkeys'],
): { ok: true } | { ok: false; reason: string } {
  const a = validateAccelerator(hotkeys.openDashboard);
  if (!a.ok) return a;
  const b = validateAccelerator(hotkeys.openPalette);
  if (!b.ok) return b;
  if (hotkeys.openDashboard.toLowerCase() === hotkeys.openPalette.toLowerCase()) {
    return { ok: false, reason: 'The two shortcuts must be different' };
  }
  return { ok: true };
}

export class HotkeyManager {
  private current: Config['hotkeys'] | null = null;
  private failures: HotkeyFailure[] = [];

  get lastFailures(): HotkeyFailure[] {
    return this.failures;
  }

  constructor(private readonly deps: HotkeyManagerDeps) {}

  getBindings(): Config['hotkeys'] | null {
    return this.current;
  }

  private attempt(name: HotkeyName, accelerator: string, failures: HotkeyFailure[]): void {
    const callback = name === 'openDashboard' ? this.deps.onOpenDashboard : this.deps.onOpenPalette;
    let registered: boolean;
    try {
      registered = this.deps.hotkeys.register(accelerator, callback);
    } catch (error) {
      failures.push({
        name,
        accelerator,
        reason: error instanceof Error ? error.message : 'registration failed',
      });
      return;
    }
    if (!registered) {
      failures.push({ name, accelerator, reason: 'accelerator already in use or invalid' });
    }
  }

  registerAll(hotkeys: Config['hotkeys']): RegisterResult {
    const failures: HotkeyFailure[] = [];
    this.attempt('openDashboard', hotkeys.openDashboard, failures);
    this.attempt('openPalette', hotkeys.openPalette, failures);
    this.failures = failures;
    if (failures.length === 0) this.current = { ...hotkeys };
    for (const failure of failures) {
      this.deps.logger.warn('hotkeys.register', 'registration failed', {
        name: failure.name,
        accelerator: failure.accelerator,
        reason: failure.reason,
      });
    }
    return { ok: failures.length === 0, failures };
  }

  /**
   * Replace bindings atomically from the caller's perspective: on any
   * failure the previous bindings are restored and failure is reported.
   */
  reregister(next: Config['hotkeys']): RegisterResult {
    const previous = this.current;
    this.deps.hotkeys.unregisterAll();
    const result = this.registerAll(next);
    if (!result.ok && previous !== null) {
      this.deps.hotkeys.unregisterAll();
      this.registerAll(previous);
    }
    return result;
  }

  unregisterAll(): void {
    this.deps.hotkeys.unregisterAll();
    this.current = null;
  }
}
