import type { Config } from '../../shared/types.js';
import type { SystemNotificationPort } from '../platform/types.js';

/**
 * OS notifications (plan Phase 14): honors master + per-type toggles,
 * click focuses the dashboard. Per-key cooldowns prevent spam
 * (used by health-check expiry in Phase 15).
 */
export type NotificationType = keyof Config['notificationTypes'];

export interface NotificationServiceDeps {
  notifications: SystemNotificationPort;
  getConfig: () => Promise<Pick<Config, 'notificationsEnabled' | 'notificationTypes'>>;
  focusDashboard: () => void;
}

export class NotificationService {
  private readonly lastShownByKey = new Map<string, number>();

  constructor(private readonly deps: NotificationServiceDeps) {}

  async notify(
    type: NotificationType,
    title: string,
    body: string,
    cooldown?: { key: string; ms: number; nowMs: number },
  ): Promise<boolean> {
    const config = await this.deps.getConfig().catch(() => null);
    if (config === null || !config.notificationsEnabled) return false;
    if (!config.notificationTypes[type]) return false;
    if (cooldown !== undefined) {
      const last = this.lastShownByKey.get(cooldown.key) ?? Number.NEGATIVE_INFINITY;
      if (cooldown.nowMs - last < cooldown.ms) return false;
      this.lastShownByKey.set(cooldown.key, cooldown.nowMs);
    }
    try {
      return this.deps.notifications.show(title, body, () => this.deps.focusDashboard());
    } catch {
      return false;
    }
  }

  /** Idle-lock warning (Phase 16): honors only the master toggle. */
  async warnAutoLock(): Promise<boolean> {
    const config = await this.deps.getConfig().catch(() => null);
    if (config === null || !config.notificationsEnabled) return false;
    try {
      return this.deps.notifications.show(
        'Multi-Session Platform',
        'Locking in 60 seconds due to inactivity. Unsaved input in open account windows will be lost.',
        () => this.deps.focusDashboard(),
      );
    } catch {
      return false;
    }
  }
}
