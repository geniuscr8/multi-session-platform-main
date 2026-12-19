import { describe, expect, it } from 'vitest';
import { TrayManager } from '../../../src/main/system/tray.js';
import { NotificationService } from '../../../src/main/system/notifications.js';
import type { Account } from '../../../src/shared/types.js';
import type {
  SystemNotificationPort,
  TrayHandle,
  TrayMenuItemLike,
  TrayPort,
} from '../../../src/main/platform/types.js';
import { FakeClock, FakeFileSystem } from '../../helpers/fakes.js';
import { createLogger } from '../../../src/main/system/logger.js';

class FakeTrayHandle implements TrayHandle {
  tooltip = '';
  menu: TrayMenuItemLike[] = [];
  private clickCb: (() => void) | null = null;
  destroyed = false;
  setToolTip(tooltip: string): void {
    this.tooltip = tooltip;
  }
  setContextMenu(items: TrayMenuItemLike[]): void {
    this.menu = items;
  }
  onClick(cb: () => void): void {
    this.clickCb = cb;
  }
  emitClick(): void {
    this.clickCb?.();
  }
  destroy(): void {
    this.destroyed = true;
  }
}

class FakeTrayPort implements TrayPort {
  handle = new FakeTrayHandle();
  create(): TrayHandle {
    return this.handle;
  }
}

function account(label: string, sortOrder: number, pinned = false): Account {
  return {
    id: `id-${label}`,
    partitionKey: 'a'.repeat(32),
    label,
    url: 'https://a.example',
    group: null,
    tags: [],
    notes: null,
    pinned,
    sortOrder,
    userAgent: null,
    adblockEnabled: false,
    healthCheckExempt: false,
    email: null,
    windowState: null,
    healthStatus: 'unknown',
    lastVerifiedAt: null,
    lastOpenedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    schemaVersion: 1,
  };
}

function makeTray(accounts: Account[], unlocked = true) {
  const fs = new FakeFileSystem();
  const logger = createLogger({ fs, clock: new FakeClock(), logsDir: '/l', userDataDir: '/d', homeDir: '/h', includeDebug: true });
  const port = new FakeTrayPort();
  const calls = { dashboard: 0, palette: 0, settings: 0, lock: 0, quit: 0, opened: [] as string[] };
  const manager = new TrayManager({
    trayPort: port,
    iconPath: '/icons/tray.ico',
    logger,
    getAccounts: () => Promise.resolve(accounts),
    getConfig: () => Promise.resolve({ closeToTray: true, lockOnTray: false }),
    isUnlocked: () => unlocked,
    isConfigured: () => true,
    openDashboard: () => { calls.dashboard += 1; },
    openPalette: () => { calls.palette += 1; },
    openSettings: () => { calls.settings += 1; },
    openAccount: (id) => { calls.opened.push(id); },
    lock: () => { calls.lock += 1; },
    quit: () => { calls.quit += 1; },
  });
  return { port, manager, calls };
}

const tick = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

describe('tray manager (plan Phase 14)', () => {
  it('builds a quick-launch menu with pinned accounts first', async () => {
    const { manager } = makeTray([
      account('second', 1),
      account('pinned-one', 2, true),
      account('first', 0),
    ]);
    const menu = await manager.buildMenu();
    const quickLaunch = menu.find((item) => item.label === 'Quick Launch');
    expect(quickLaunch?.submenu?.map((item) => item.label)).toEqual(['pinned-one', 'first', 'second']);
    expect(menu.map((i) => i.label).filter(Boolean)).toContain('Lock');
  });

  it('disables Lock while locked and Quick Launch with no accounts', async () => {
    const { manager } = makeTray([], false);
    const menu = await manager.buildMenu();
    expect(menu.find((i) => i.label === 'Lock')?.enabled).toBe(false);
    expect(menu.find((i) => i.label === 'Quick Launch')?.enabled).toBe(false);
  });

  it('left click opens the dashboard and menu actions fire', async () => {
    const { port, manager, calls } = makeTray([account('one', 0)]);
    expect(manager.start()).toBe(true);
    await tick();
    port.handle.emitClick();
    expect(calls.dashboard).toBe(1);
    const quickLaunch = port.handle.menu.find((i) => i.label === 'Quick Launch');
    quickLaunch?.submenu?.[0]?.click?.();
    expect(calls.opened).toEqual(['id-one']);
    port.handle.menu.find((i) => i.label === 'Quit')?.click?.();
    expect(calls.quit).toBe(1);
  });

  it('continues without a tray when creation fails', () => {
    const fs = new FakeFileSystem();
    const logger = createLogger({ fs, clock: new FakeClock(), logsDir: '/l', userDataDir: '/d', homeDir: '/h', includeDebug: true });
    const failing: TrayPort = {
      create: () => {
        throw new Error('no icon');
      },
    };
    const manager = new TrayManager({
      trayPort: failing,
      iconPath: '/missing.ico',
      logger,
      getAccounts: () => Promise.resolve([]),
      getConfig: () => Promise.resolve({ closeToTray: true, lockOnTray: false }),
      isUnlocked: () => true,
      isConfigured: () => true,
      openDashboard: () => undefined,
      openPalette: () => undefined,
      openSettings: () => undefined,
      openAccount: () => undefined,
      lock: () => undefined,
      quit: () => undefined,
    });
    expect(manager.start()).toBe(false);
    expect(manager.active).toBe(false);
  });
});

class FakeNotificationPort implements SystemNotificationPort {
  shown: Array<{ title: string; body: string }> = [];
  private clickCb: (() => void) | null = null;
  show(title: string, body: string, onClick: () => void): boolean {
    this.shown.push({ title, body });
    this.clickCb = onClick;
    return true;
  }
  emitClick(): void {
    this.clickCb?.();
  }
}

function makeNotifications(enabled = true, types = { sessionExpired: true, backupFailed: true, updateAvailable: true }) {
  const port = new FakeNotificationPort();
  let focused = 0;
  const service = new NotificationService({
    notifications: port,
    getConfig: () => Promise.resolve({ notificationsEnabled: enabled, notificationTypes: types }),
    focusDashboard: () => { focused += 1; },
  });
  return { port, service, focused: () => focused };
}

describe('notification service (plan Phase 14)', () => {
  it('shows notifications and focuses the dashboard on click', async () => {
    const { port, service, focused } = makeNotifications();
    expect(await service.notify('sessionExpired', 'Title', 'Body')).toBe(true);
    expect(port.shown).toEqual([{ title: 'Title', body: 'Body' }]);
    port.emitClick();
    expect(focused()).toBe(1);
  });

  it('honors the master toggle and per-type toggles', async () => {
    const off = makeNotifications(false);
    expect(await off.service.notify('sessionExpired', 'T', 'B')).toBe(false);
    const typeOff = makeNotifications(true, { sessionExpired: false, backupFailed: true, updateAvailable: true });
    expect(await typeOff.service.notify('sessionExpired', 'T', 'B')).toBe(false);
    expect(await typeOff.service.notify('backupFailed', 'T', 'B')).toBe(true);
  });

  it('enforces per-key cooldowns', async () => {
    const { service } = makeNotifications();
    expect(await service.notify('sessionExpired', 'T', 'B', { key: 'acc-1', ms: 3_600_000, nowMs: 1_000 })).toBe(true);
    expect(await service.notify('sessionExpired', 'T', 'B', { key: 'acc-1', ms: 3_600_000, nowMs: 2_000 })).toBe(false);
    expect(await service.notify('sessionExpired', 'T', 'B', { key: 'acc-1', ms: 3_600_000, nowMs: 1_000 + 3_600_000 })).toBe(true);
  });
});
