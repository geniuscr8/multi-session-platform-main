import { describe, expect, it } from 'vitest';
import { applyContentsPolicy, applySessionPolicy, isHttpUrl } from '../../../src/main/windows/policies.js';
import type { PolicyDeps } from '../../../src/main/windows/policies.js';
import type { ContentsLike, SessionLike, ShellPort } from '../../../src/main/platform/types.js';
import { FakeClock, FakeFileSystem } from '../../helpers/fakes.js';
import { createLogger } from '../../../src/main/system/logger.js';
import type { Logger } from '../../../src/main/system/logger.js';

class FakeSession implements SessionLike {
  permissionRequest: ((wc: unknown, permission: string, cb: (granted: boolean) => void) => void) | null = null;
  permissionCheck: ((wc: unknown, permission: string, origin: string) => boolean) | null = null;
  downloadHandler: ((event: { preventDefault(): void }, item: { cancel(): void }) => void) | null = null;

  setPermissionRequestHandler(handler: FakeSession['permissionRequest']): void {
    this.permissionRequest = handler;
  }
  setPermissionCheckHandler(handler: FakeSession['permissionCheck']): void {
    this.permissionCheck = handler;
  }
  on(event: 'will-download', listener: (event: { preventDefault(): void }, item: { cancel(): void }) => void): void {
    if (event === 'will-download') this.downloadHandler = listener;
  }
  setCertificateVerifyProc(): void {
    // not used by the app: certificate errors are denied by default
  }
  webRequestOnCompleted(): void {}
  clearStorageData(): Promise<void> {
    return Promise.resolve();
  }
  clearCache(): Promise<void> {
    return Promise.resolve();
  }
  clearAuthCache(): Promise<void> {
    return Promise.resolve();
  }
}

class FakeContents implements ContentsLike {
  readonly handlers = new Map<string, (event: { preventDefault(): void }, url: string) => void>();
  readonly genericHandlers = new Map<string, (event: { preventDefault(): void }) => void>();
  openHandler: ((details: { url: string }) => { action: 'allow' | 'deny' }) | null = null;
  userAgent: string | null = null;

  on(event: 'will-navigate' | 'will-redirect' | 'will-attach-webview', listener: (...args: never[]) => void): void {
    if (event === 'will-attach-webview') {
      this.genericHandlers.set(event, listener as unknown as (event: { preventDefault(): void }) => void);
    } else {
      this.handlers.set(event, listener as unknown as (event: { preventDefault(): void }, url: string) => void);
    }
  }
  setWindowOpenHandler(handler: (details: { url: string }) => { action: 'allow' | 'deny' }): void {
    this.openHandler = handler;
  }
  setUserAgent(ua: string): void {
    this.userAgent = ua;
  }
  emit(event: 'will-navigate' | 'will-redirect', url: string): { prevented: boolean } {
    let prevented = false;
    this.handlers.get(event)?.({ preventDefault: () => (prevented = true) }, url);
    return { prevented };
  }
  emitWebview(): { prevented: boolean } {
    let prevented = false;
    this.genericHandlers.get('will-attach-webview')?.({ preventDefault: () => (prevented = true) });
    return { prevented };
  }
}

function makeDeps(overrides: Partial<PolicyDeps> = {}): PolicyDeps & { openedPopups: string[]; openedExternal: string[] } {
  const openedPopups: string[] = [];
  const openedExternal: string[] = [];
  const shell: ShellPort = { openExternal: (url) => { openedExternal.push(url); return Promise.resolve(); }, openPath: () => Promise.resolve() };
  const fs = new FakeFileSystem();
  const clock = new FakeClock();
  const logger: Logger = createLogger({
    fs,
    clock,
    logsDir: '/data/logs',
    userDataDir: '/data/app',
    homeDir: '/home/u',
    includeDebug: true,
  });
  return {
    logger,
    shell,
    allowExternalBrowserForPopups: true,
    isDashboardUrl: (url) => url.startsWith('file:') || url.startsWith('http://localhost:5173'),
    openPopup: (url) => { openedPopups.push(url); return true; },
    openedPopups,
    openedExternal,
    ...overrides,
  };
}

describe('session policy (plan §4.1 SEC-11)', () => {
  it('denies permission requests and checks', () => {
    const session = new FakeSession();
    applySessionPolicy(session, makeDeps());
    let granted: boolean | null = null;
    session.permissionRequest?.(null, 'media', (g) => (granted = g));
    expect(granted).toBe(false);
    expect(session.permissionCheck?.(null, 'media', 'https://a.example')).toBe(false);
  });

  it('cancels downloads', () => {
    const session = new FakeSession();
    applySessionPolicy(session, makeDeps());
    let prevented = false;
    let cancelled = false;
    session.downloadHandler?.({ preventDefault: () => (prevented = true) }, { cancel: () => (cancelled = true) });
    expect(prevented).toBe(true);
    expect(cancelled).toBe(true);
  });
});

describe('contents policy', () => {
  it('accepts http(s) and blocks other schemes in account windows', () => {
    const contents = new FakeContents();
    applyContentsPolicy(contents, 'account', makeDeps());
    expect(contents.emit('will-navigate', 'https://a.example/page').prevented).toBe(false);
    expect(contents.emit('will-navigate', 'http://a.example/page').prevented).toBe(false);
    expect(contents.emit('will-navigate', 'file:///etc/passwd').prevented).toBe(true);
    expect(contents.emit('will-navigate', 'javascript:alert(1)').prevented).toBe(true);
    expect(contents.emit('will-navigate', 'data:text/html,x').prevented).toBe(true);
    expect(contents.emit('will-navigate', 'blob:https://a.example/x').prevented).toBe(true);
    expect(contents.emit('will-redirect', 'file:///etc/passwd').prevented).toBe(true);
  });

  it('blocks webviews on every window', () => {
    const contents = new FakeContents();
    applyContentsPolicy(contents, 'account', makeDeps());
    expect(contents.emitWebview().prevented).toBe(true);
  });

  it('opens account popups as same-partition children, capped at 3', () => {
    const contents = new FakeContents();
    const deps = makeDeps();
    applyContentsPolicy(contents, 'account', deps);
    for (let i = 0; i < 3; i += 1) {
      expect(contents.openHandler?.({ url: `https://a.example/${i}` })).toEqual({ action: 'deny' });
    }
    expect(deps.openedPopups).toHaveLength(3);
    // Fourth goes to the system browser when allowed.
    expect(contents.openHandler?.({ url: 'https://a.example/4' })).toEqual({ action: 'deny' });
    expect(deps.openedExternal).toEqual(['https://a.example/4']);
  });

  it('denies popups when external browser is not allowed', () => {
    const contents = new FakeContents();
    const deps = makeDeps({ allowExternalBrowserForPopups: false, openPopup: () => false });
    applyContentsPolicy(contents, 'account', deps);
    expect(contents.openHandler?.({ url: 'https://a.example' })).toEqual({ action: 'deny' });
    expect(deps.openedExternal).toEqual([]);
  });

  it('blocks non-http popups and all dashboard popups', () => {
    const account = new FakeContents();
    applyContentsPolicy(account, 'account', makeDeps());
    expect(account.openHandler?.({ url: 'file:///etc/passwd' })).toEqual({ action: 'deny' });

    const dashboard = new FakeContents();
    applyContentsPolicy(dashboard, 'dashboard', makeDeps());
    expect(dashboard.openHandler?.({ url: 'https://evil.example' })).toEqual({ action: 'deny' });
  });

  it('restricts dashboard navigation to the app origin', () => {
    const contents = new FakeContents();
    applyContentsPolicy(contents, 'dashboard', makeDeps());
    expect(contents.emit('will-navigate', 'http://localhost:5173/settings').prevented).toBe(false);
    expect(contents.emit('will-navigate', 'https://evil.example').prevented).toBe(true);
  });

  it('denies popups in health windows', () => {
    const contents = new FakeContents();
    applyContentsPolicy(contents, 'health', makeDeps());
    expect(contents.openHandler?.({ url: 'https://a.example' })).toEqual({ action: 'deny' });
  });
});

describe('isHttpUrl', () => {
  it('accepts only http(s)', () => {
    expect(isHttpUrl('https://a.example')).toBe(true);
    expect(isHttpUrl('http://a.example')).toBe(true);
    expect(isHttpUrl('file:///x')).toBe(false);
    expect(isHttpUrl('nonsense')).toBe(false);
  });
});
