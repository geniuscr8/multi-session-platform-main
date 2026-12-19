import type { Account, Config } from '../../shared/types.js';
import type { TrayHandle, TrayMenuItemLike, TrayPort } from '../platform/types.js';
import type { Logger } from './logger.js';

/**
 * System tray (plan Phase 14): quick-launch menu rebuilt on account
 * changes, close-to-tray handling lives in main wiring. A missing icon
 * leaves the app fully functional without a tray.
 */
export interface TrayManagerDeps {
  trayPort: TrayPort;
  iconPath: string;
  logger: Logger;
  getAccounts: () => Promise<Account[]>;
  getConfig: () => Promise<Pick<Config, 'closeToTray' | 'lockOnTray'>>;
  isUnlocked: () => boolean;
  isConfigured: () => boolean;
  openDashboard: () => void;
  openPalette: () => void;
  openSettings: () => void;
  openAccount: (id: string) => void;
  lock: () => void;
  quit: () => void;
}

export class TrayManager {
  private handle: TrayHandle | null = null;

  constructor(private readonly deps: TrayManagerDeps) {}

  get active(): boolean {
    return this.handle !== null;
  }

  start(): boolean {
    try {
      this.handle = this.deps.trayPort.create(this.deps.iconPath, 'Multi-Session Platform');
    } catch (error) {
      this.deps.logger.warn('tray.start', 'tray unavailable', {
        message: error instanceof Error ? error.message : 'unknown',
      });
      this.handle = null;
      return false;
    }
    this.handle.onClick(() => this.deps.openDashboard());
    void this.refresh();
    return true;
  }

  async buildMenu(): Promise<TrayMenuItemLike[]> {
    const accounts = await this.deps.getAccounts().catch(() => [] as Account[]);
    const sorted = [...accounts].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return a.sortOrder - b.sortOrder;
    });
    const canLock = this.deps.isConfigured() && this.deps.isUnlocked();
    return [
      { label: 'Open Dashboard', click: () => this.deps.openDashboard() },
      { label: 'Command Palette', click: () => this.deps.openPalette() },
      {
        label: 'Quick Launch',
        enabled: sorted.length > 0,
        submenu: sorted.map((account) => ({
          label: account.label,
          click: () => this.deps.openAccount(account.id),
        })),
      },
      { type: 'separator' },
      { label: 'Lock', enabled: canLock, click: () => this.deps.lock() },
      { label: 'Settings', click: () => this.deps.openSettings() },
      { type: 'separator' },
      { label: 'Quit', click: () => this.deps.quit() },
    ];
  }

  async refresh(): Promise<void> {
    if (this.handle === null) return;
    this.handle.setContextMenu(await this.buildMenu());
  }

  destroy(): void {
    this.handle?.destroy();
    this.handle = null;
  }
}
