/**
 * Per-store recovery state (plan §7.0.4): set when a store cannot be
 * recovered automatically. Never resets data. Exposed through lock.status
 * from Phase 16; until then through this registry.
 */
export type RecoveryStoreName = 'accounts' | 'groups' | 'config' | 'workspaces' | 'templates';

export interface RecoveryEntry {
  store: RecoveryStoreName;
  reason: string;
  at: string;
}

export class RecoveryRegistry {
  private readonly entries = new Map<RecoveryStoreName, RecoveryEntry>();

  markRequired(store: RecoveryStoreName, reason: string, at: string): void {
    this.entries.set(store, { store, reason, at });
  }

  clear(store: RecoveryStoreName): void {
    this.entries.delete(store);
  }

  isRequired(): boolean {
    return this.entries.size > 0;
  }

  all(): RecoveryEntry[] {
    return [...this.entries.values()];
  }
}
