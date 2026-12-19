import type { ShellPort, WindowFactoryPort, WindowHandle } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import { applyContentsPolicy } from './policies.js';

/**
 * Dashboard window (plan Phase 6): application UI, restricted to the app
 * origin, popups denied, no webviews.
 */
export interface DashboardWindowDeps {
  windowFactory: WindowFactoryPort;
  preloadPath: string;
  devUrl?: string;
  /** Renderer index.html path for production loads. */
  loadFile: string;
  logger: Logger;
  shell: ShellPort;
  /** Return true to prevent closing (close-to-tray, plan Phase 14). */
  onCloseAttempt?: () => boolean;
}

/** True for the app's own origin (dev server) or packaged file: URLs. */
export function isDashboardUrl(url: string, devUrl?: string): boolean {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'file:') return true;
    if (devUrl !== undefined) return parsed.origin === new URL(devUrl).origin;
    return false;
  } catch {
    return false;
  }
}

export function createDashboardWindow(deps: DashboardWindowDeps): WindowHandle {
  const win = deps.windowFactory.create({
    width: 1200,
    height: 800,
    title: 'Multi-Session Platform',
    preloadPath: deps.preloadPath,
  });
  applyContentsPolicy(win.contents, 'dashboard', {
    logger: deps.logger,
    shell: deps.shell,
    allowExternalBrowserForPopups: false,
    isDashboardUrl: (url) => isDashboardUrl(url, deps.devUrl),
    openPopup: () => false,
  });
  if (deps.onCloseAttempt !== undefined) {
    const onCloseAttempt = deps.onCloseAttempt;
    win.onCloseAttempt(onCloseAttempt);
  }
  if (deps.devUrl !== undefined) {
    void win.loadURL(deps.devUrl);
  } else {
    void win.loadFile(deps.loadFile);
  }
  return win;
}
