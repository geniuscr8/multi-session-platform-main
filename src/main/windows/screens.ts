import type { ShellPort, WindowFactoryPort, WindowHandle } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import { applyContentsPolicy } from './policies.js';
import { isDashboardUrl } from './dashboard.js';

/**
 * Setup and lock screen windows (plan Phase 16): application UI like the
 * dashboard, restricted to the app origin, popups denied.
 */
export interface ScreenWindowDeps {
  windowFactory: WindowFactoryPort;
  preloadPath: string;
  /** Packaged renderer file for this screen. */
  loadFile: string;
  /** Dev-server URL for this screen (takes precedence over loadFile). */
  devUrl?: string;
  logger: Logger;
  shell: ShellPort;
}

function createScreen(
  title: string,
  deps: ScreenWindowDeps,
): WindowHandle {
  const win = deps.windowFactory.create({
    width: 460,
    height: 560,
    title,
    preloadPath: deps.preloadPath,
  });
  applyContentsPolicy(win.contents, 'dashboard', {
    logger: deps.logger,
    shell: deps.shell,
    allowExternalBrowserForPopups: false,
    isDashboardUrl: (url) => isDashboardUrl(url, deps.devUrl),
    openPopup: () => false,
  });
  if (deps.devUrl !== undefined) {
    void win.loadURL(deps.devUrl);
  } else {
    void win.loadFile(deps.loadFile);
  }
  return win;
}

export function createSetupWindow(deps: ScreenWindowDeps): WindowHandle {
  return createScreen('Set up Multi-Session Platform', deps);
}

export function createLockWindow(deps: ScreenWindowDeps): WindowHandle {
  return createScreen('Unlock Multi-Session Platform', deps);
}
