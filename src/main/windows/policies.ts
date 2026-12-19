import type { ContentsLike, SessionLike, ShellPort } from '../platform/types.js';
import type { Logger } from '../system/logger.js';

/**
 * Session and navigation policy (plan §4.1 SEC-11). Applied to every
 * partition before content loads (via `session-created`) and to every
 * dashboard/account/health window.
 */
export type WindowKind = 'dashboard' | 'account' | 'health';

export interface PolicyDeps {
  logger: Logger;
  shell: ShellPort;
  allowExternalBrowserForPopups: boolean;
  /** True only for the application's own dashboard origin/file. */
  isDashboardUrl(url: string): boolean;
  /** Creates a same-partition child window with no preload. */
  openPopup(url: string): boolean;
  maxPopupsPerAccount?: number;
}

const HTTP_SCHEMES: ReadonlySet<string> = new Set(['http:', 'https:']);

export function isHttpUrl(url: string): boolean {
  try {
    return HTTP_SCHEMES.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

/**
 * Permissions, downloads, and certificates. Certificate errors are denied
 * by Electron's default handling and no override UI exists (plan §4.1);
 * the app never listens for `certificate-error` to accept one.
 */
export function applySessionPolicy(session: SessionLike, deps: PolicyDeps): void {
  session.setPermissionRequestHandler((_webContents, permission, callback) => {
    deps.logger.warn('policy.permission', 'permission denied', { permission });
    callback(false);
  });
  session.setPermissionCheckHandler(() => false);

  session.on('will-download', (event, item) => {
    event.preventDefault();
    item.cancel();
    deps.logger.warn('policy.download', 'download blocked', { code: 'DOWNLOAD_BLOCKED' });
  });
}

const popupCounts = new WeakMap<ContentsLike, number>();

export function applyContentsPolicy(
  contents: ContentsLike,
  kind: WindowKind,
  deps: PolicyDeps,
): void {
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
    deps.logger.warn('policy.webview', 'webview blocked');
  });

  const gate = (event: { preventDefault(): void }, allowed: boolean): void => {
    if (allowed) return;
    event.preventDefault();
    deps.logger.warn('policy.navigation', 'navigation blocked', { code: 'NAVIGATION_BLOCKED' });
  };

  if (kind === 'dashboard') {
    contents.on('will-navigate', (event, url) => gate(event, deps.isDashboardUrl(url)));
    contents.on('will-redirect', (event, url) => gate(event, deps.isDashboardUrl(url)));
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    return;
  }

  contents.on('will-navigate', (event, url) => gate(event, isHttpUrl(url)));
  contents.on('will-redirect', (event, url) => gate(event, isHttpUrl(url)));

  if (kind === 'health') {
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    return;
  }

  contents.setWindowOpenHandler(({ url }) => {
    if (!isHttpUrl(url)) {
      deps.logger.warn('policy.popup', 'popup blocked', { code: 'NAVIGATION_BLOCKED' });
      return { action: 'deny' };
    }
    const count = popupCounts.get(contents) ?? 0;
    const max = deps.maxPopupsPerAccount ?? 3;
    if (count < max && deps.openPopup(url)) {
      popupCounts.set(contents, count + 1);
      return { action: 'deny' };
    }
    if (deps.allowExternalBrowserForPopups) {
      void deps.shell.openExternal(url);
      return { action: 'deny' };
    }
    deps.logger.warn('policy.popup', 'popup blocked', { code: 'NAVIGATION_BLOCKED' });
    return { action: 'deny' };
  });
}
