import type { Account, Config } from '../../shared/types.js';
import type { ShellPort, WindowFactoryPort, WindowHandle } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import { resolveUserAgent } from '../features/userAgent.js';
import { derivePartition } from '../sessions/partitions.js';
import { applyContentsPolicy, type PolicyDeps } from './policies.js';
import type { WindowRegistry } from './registry.js';
import {
  defaultPlacement,
  WINDOW_DEFAULTS,
  type WindowStateTracker,
  clampToVisible,
} from './windowState.js';
import type { ScreenPort } from '../platform/types.js';

/**
 * Account windows (plan Phase 6): one isolated persist: partition per
 * account, no preload, no IPC, policies applied before load.
 */
export interface AccountWindowDeps {
  windowFactory: WindowFactoryPort;
  registry: WindowRegistry;
  logger: Logger;
  shell: ShellPort;
  config: Config;
  onOpened?: (accountId: string) => void;
  /** Fires only when a new window is created (not on focus). */
  onNewWindow?: (account: Account) => void;
  /** Persists geometry/zoom for the window (Phase 13). */
  windowStateTracker?: WindowStateTracker;
  /** Computes first-open placement when no saved state exists. */
  screen?: ScreenPort;
}

export function openAccountWindow(account: Account, deps: AccountWindowDeps): string {
  const existing = deps.registry.get(account.id);
  if (existing !== undefined && !existing.isDestroyed()) {
    existing.focus();
    return account.id;
  }

  const partition = derivePartition(account.partitionKey);
  const popups = new Set<WindowHandle>();

  const policyDeps: PolicyDeps = {
    logger: deps.logger,
    shell: deps.shell,
    allowExternalBrowserForPopups: deps.config.allowExternalBrowserForPopups,
    isDashboardUrl: () => false,
    openPopup: (url) => {
      const popup = deps.windowFactory.create({
        width: 1000,
        height: 700,
        title: account.label,
        partition,
      });
      popups.add(popup);
      popup.onClosed(() => popups.delete(popup));
      applyContentsPolicy(popup.contents, 'account', policyDeps);
      void popup.loadURL(url).catch(() => {
        deps.logger.warn('account.popup', 'popup load failed');
      });
      return true;
    },
  };

  const saved = account.windowState;
  const placement =
    saved !== null && deps.screen !== undefined
      ? clampToVisible(saved, deps.screen.getAllDisplays())
      : saved;
  const firstOpen =
    saved === null && deps.screen !== undefined ? defaultPlacement(deps.screen) : null;

  const win = deps.windowFactory.create({
    width: placement?.width ?? firstOpen?.width ?? WINDOW_DEFAULTS.width,
    height: placement?.height ?? firstOpen?.height ?? WINDOW_DEFAULTS.height,
    ...(placement !== null && placement !== undefined
      ? { x: placement.x, y: placement.y }
      : firstOpen !== null
        ? { x: firstOpen.x, y: firstOpen.y }
        : {}),
    title: account.label,
    partition,
  });
  if (placement?.maximized === true) win.maximize();
  if (placement !== null && placement !== undefined && placement.zoomLevel !== 0) {
    const zoom = placement.zoomLevel;
    win.onDidFinishLoad(() => win.setZoomLevel(zoom));
  }
  win.contents.setUserAgent(resolveUserAgent(account, deps.config));
  applyContentsPolicy(win.contents, 'account', policyDeps);
  deps.registry.set(account.id, win);
  deps.windowStateTracker?.attach(win, account.id);

  void win.loadURL(account.url).catch(() => {
    deps.logger.error('account.window', 'load failed', { code: 'SESSION_WINDOW_FAILED' });
  });
  deps.onOpened?.(account.id);
  deps.onNewWindow?.(account);
  return account.id;
}
