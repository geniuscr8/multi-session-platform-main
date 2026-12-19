import { join } from 'node:path';
import type {
  Account,
  DeviceProfileId,
  NetworkEntry,
  PageSnapshot,
  ScreenshotResult,
} from '../../shared/types.js';
import { deviceProfileSpec } from '../../shared/types.js';
import { AppError } from '../../shared/errors.js';
import type {
  BrowserToolsPort,
  ClockPort,
  FileSystemPort,
  NetworkEventLike,
} from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import type { WindowHandle } from '../platform/types.js';
import type { WindowRegistry } from '../windows/registry.js';

/**
 * Advanced browsing tools for account windows (screenshots, page
 * extraction, network log, device emulation). All actions target the
 * account's open window; nothing is ever injected into the dashboard.
 */
export interface BrowserToolsServiceDeps {
  registry: WindowRegistry;
  port: BrowserToolsPort;
  fs: FileSystemPort;
  clock: ClockPort;
  logger: Logger;
  paths: AppPaths;
  /** Per-account network ring buffer size. */
  maxNetworkEntries?: number;
}

const EXTRACT_SCRIPT = `(() => {
  const text = document.body ? document.body.innerText : '';
  const links = Array.from(document.querySelectorAll('a[href]')).slice(0, 500).map((a) => ({
    href: a.href,
    text: (a.textContent || '').trim().slice(0, 200),
  }));
  const meta = {};
  for (const m of Array.from(document.querySelectorAll('meta[name], meta[property]'))) {
    const key = m.getAttribute('name') || m.getAttribute('property');
    if (key && !(key in meta)) meta[key] = (m.getAttribute('content') || '').slice(0, 500);
  }
  return {
    url: location.href,
    title: document.title,
    text: text.slice(0, 200000),
    links,
    meta,
  };
})()`;

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export class BrowserToolsService {
  private readonly networkBuffers = new Map<string, NetworkEntry[]>();
  private readonly stops = new Map<string, () => void>();

  constructor(private readonly deps: BrowserToolsServiceDeps) {}

  private requireWindow(account: Account): WindowHandle {
    const win = this.deps.registry.get(account.id);
    if (win === undefined || win.isDestroyed()) throw new AppError('SESSION_WINDOW_FAILED');
    return win;
  }

  private pushNetworkEvent(accountId: string, event: NetworkEventLike): void {
    const entry: NetworkEntry = {
      url: event.url,
      method: event.method,
      statusCode: event.statusCode,
      resourceType: event.resourceType,
      at: this.deps.clock.nowIso(),
      durationMs: event.durationMs,
      fromCache: event.fromCache,
      error: event.errorText,
    };
    const buffer = this.networkBuffers.get(accountId) ?? [];
    buffer.push(entry);
    const max = this.deps.maxNetworkEntries ?? 1000;
    if (buffer.length > max) buffer.splice(0, buffer.length - max);
    this.networkBuffers.set(accountId, buffer);
  }

  /**
   * Called for every newly created account window: applies the account's
   * device profile and starts network capture for its lifetime. The window
   * is looked up from the registry when not passed explicitly.
   */
  watch(account: Account, win?: WindowHandle): void {
    const target = win ?? this.deps.registry.get(account.id);
    if (target === undefined || target.isDestroyed()) return;
    const id = target.webContentsId();
    const profileId: DeviceProfileId = account.deviceProfile ?? 'native';
    const profile = deviceProfileSpec(profileId);
    if (profile.id !== 'native') {
      void this.deps.port.applyDeviceProfile(id, profile).catch((error: unknown) => {
        this.deps.logger.debug('browserTools.device', 'device profile failed', {
          message: error instanceof Error ? error.message : 'unknown',
        });
      });
    }
    void this.deps.port
      .startNetworkCapture(id, (event) => this.pushNetworkEvent(account.id, event))
      .then((stop) => {
        this.stops.set(account.id, stop);
        target.onClosed(() => {
          stop();
          this.stops.delete(account.id);
        });
      })
      .catch((error: unknown) => {
        this.deps.logger.debug('browserTools.network', 'network capture failed', {
          message: error instanceof Error ? error.message : 'unknown',
        });
      });
  }

  /** Full-page PNG of the account window, saved under Screenshots/. */
  async screenshot(account: Account): Promise<ScreenshotResult> {
    const win = this.requireWindow(account);
    const shot = await this.deps.port.captureFullPage(win.webContentsId());
    await this.deps.fs.mkdir(this.deps.paths.screenshotsDir);
    const stamp = this.deps.clock.nowIso().replace(/[:.]/g, '-');
    const path = join(this.deps.paths.screenshotsDir, `shot-${account.id}-${stamp}.png`);
    await this.deps.fs.writeBytes(path, base64ToBytes(shot.pngBase64));
    return { path, width: shot.width, height: shot.height };
  }

  /** Readable snapshot (text, links, meta) of the account window's page. */
  async extract(account: Account): Promise<PageSnapshot> {
    const win = this.requireWindow(account);
    const raw = await this.deps.port.executeJavaScript(win.webContentsId(), EXTRACT_SCRIPT);
    const record = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
    const links = Array.isArray(record['links'])
      ? (record['links'] as unknown[])
          .filter(
            (link): link is { href: string; text: string } =>
              typeof link === 'object' &&
              link !== null &&
              typeof (link as Record<string, unknown>)['href'] === 'string' &&
              typeof (link as Record<string, unknown>)['text'] === 'string',
          )
          .slice(0, 500)
      : [];
    const meta: Record<string, string> = {};
    if (typeof record['meta'] === 'object' && record['meta'] !== null) {
      for (const [key, value] of Object.entries(record['meta'] as Record<string, unknown>)) {
        if (typeof value === 'string') meta[key] = value;
      }
    }
    return {
      url: typeof record['url'] === 'string' ? record['url'] : '',
      title: typeof record['title'] === 'string' ? record['title'] : '',
      text: typeof record['text'] === 'string' ? record['text'] : '',
      links,
      meta,
      capturedAt: this.deps.clock.nowIso(),
    };
  }

  networkLog(account: Account, limit?: number): NetworkEntry[] {
    const buffer = this.networkBuffers.get(account.id) ?? [];
    if (limit === undefined) return [...buffer];
    return buffer.slice(-limit);
  }

  clearNetworkLog(account: Account): void {
    this.networkBuffers.set(account.id, []);
  }
}
