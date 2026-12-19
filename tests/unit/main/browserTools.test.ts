import { describe, expect, it } from 'vitest';
import { BrowserToolsService } from '../../../src/main/sessions/browserTools.js';
import { WindowRegistry } from '../../../src/main/windows/registry.js';
import type { BrowserToolsPort, NetworkEventLike } from '../../../src/main/platform/types.js';
import type { Account } from '../../../src/shared/types.js';
import { FakeWindow } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';

function account(overrides: Partial<Account> = {}): Account {
  return {
    id: 'a',
    partitionKey: 'a'.repeat(32),
    label: 'Alpha',
    url: 'https://alpha.example',
    group: null,
    tags: [],
    notes: null,
    pinned: false,
    sortOrder: 0,
    userAgent: null,
    adblockEnabled: false,
    healthCheckExempt: false,
    email: null,
    deviceProfile: null,
    windowState: null,
    healthStatus: 'unknown',
    lastVerifiedAt: null,
    lastOpenedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    schemaVersion: 1,
    ...overrides,
  };
}

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

function makePort(): {
  port: BrowserToolsPort;
  emit: (event: NetworkEventLike) => void;
  stops: () => number;
  profiles: string[];
  captures: () => number;
} {
  let networkCb: ((event: NetworkEventLike) => void) | null = null;
  let stops = 0;
  let captures = 0;
  const profiles: string[] = [];
  const port: BrowserToolsPort = {
    executeJavaScript: () =>
      Promise.resolve({
        url: 'https://alpha.example/page',
        title: 'Alpha page',
        text: 'hello world',
        links: [{ href: 'https://alpha.example/a', text: 'A' }, { bad: true }],
        meta: { description: 'desc', broken: 42 },
      }),
    captureFullPage: () => {
      captures += 1;
      return Promise.resolve({ pngBase64: btoa('png-bytes'), width: 800, height: 1200 });
    },
    applyDeviceProfile: (_id, profile) => {
      profiles.push(profile.id);
      return Promise.resolve();
    },
    startNetworkCapture: (_id, onEvent) => {
      networkCb = onEvent;
      return Promise.resolve(() => {
        stops += 1;
        networkCb = null;
      });
    },
  };
  return {
    port,
    emit: (event) => networkCb?.(event),
    stops: () => stops,
    profiles,
    captures: () => captures,
  };
}

function makeService(): {
  service: BrowserToolsService;
  registry: WindowRegistry;
  win: FakeWindow;
  port: ReturnType<typeof makePort>;
  ctx: ReturnType<typeof makeStorageContext>;
} {
  const ctx = makeStorageContext();
  const registry = new WindowRegistry();
  const win = new FakeWindow({ width: 1000, height: 700, title: 'Alpha' });
  registry.set('a', win);
  const port = makePort();
  const service = new BrowserToolsService({
    registry,
    port: port.port,
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
  });
  return { service, registry, win, port, ctx };
}

describe('browser tools service', () => {
  it('captures network entries while the window is open and clears on request', async () => {
    const { service, win, port } = makeService();
    service.watch(account(), win);
    await flush();
    port.emit({
      url: 'https://alpha.example/api',
      method: 'GET',
      statusCode: 200,
      resourceType: 'XHR',
      atMs: 0,
      durationMs: 12,
      fromCache: false,
      errorText: null,
    });
    expect(service.networkLog(account())).toHaveLength(1);
    expect(service.networkLog(account())[0]?.url).toBe('https://alpha.example/api');

    service.clearNetworkLog(account());
    expect(service.networkLog(account())).toEqual([]);

    win.close();
    expect(port.stops()).toBe(1);
  });

  it('applies a non-native device profile when the window opens', async () => {
    const { service, win, port } = makeService();
    service.watch(account({ deviceProfile: 'iphone-15' }), win);
    await flush();
    expect(port.profiles).toEqual(['iphone-15']);
  });

  it('saves a full-page screenshot under the screenshots directory', async () => {
    const { service, ctx } = makeService();
    const result = await service.screenshot(account());
    expect(result.width).toBe(800);
    expect(result.height).toBe(1200);
    expect(result.path.startsWith(ctx.paths.screenshotsDir)).toBe(true);
    expect(ctx.fs.bytes.has(result.path)).toBe(true);
  });

  it('extracts page text, sanitized links and meta', async () => {
    const { service } = makeService();
    const snapshot = await service.extract(account());
    expect(snapshot.title).toBe('Alpha page');
    expect(snapshot.text).toBe('hello world');
    expect(snapshot.links).toEqual([{ href: 'https://alpha.example/a', text: 'A' }]);
    expect(snapshot.meta).toEqual({ description: 'desc' });
  });

  it('fails with a clear error when the account window is not open', async () => {
    const { service, registry } = makeService();
    registry.closeAll();
    await expect(service.screenshot(account())).rejects.toThrow();
  });
});
