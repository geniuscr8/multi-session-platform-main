import { webContents } from 'electron';
import type { DeviceProfileSpec } from '../../shared/types.js';
import type {
  BrowserToolsPort,
  NetworkEventLike,
  ScreenshotBytes,
} from './types.js';

/**
 * CDP-backed implementation of the advanced browsing port (screenshots,
 * scraping, network capture, device emulation). A webContents has at most
 * one debugger client, so every operation shares one attachment per
 * webContents and commands are serialized through a promise queue.
 */

interface PendingRequest {
  url: string;
  method: string;
  resourceType: string;
  startedMs: number;
  statusCode: number | null;
  fromCache: boolean;
}

interface DebugState {
  wc: Electron.WebContents;
  dbg: Electron.Debugger;
  queue: Promise<unknown>;
  networkListeners: Set<(event: NetworkEventLike) => void>;
  requests: Map<string, PendingRequest>;
}

const states = new Map<number, DebugState>();

function ensureState(wc: Electron.WebContents): DebugState {
  const existing = states.get(wc.id);
  if (existing !== undefined) {
    if (existing.dbg.isAttached()) return existing;
    states.delete(wc.id);
  }
  const dbg = wc.debugger;
  if (!dbg.isAttached()) dbg.attach('1.3');
  const state: DebugState = {
    wc,
    dbg,
    queue: Promise.resolve(),
    networkListeners: new Set(),
    requests: new Map(),
  };
  dbg.on('message', (_event, method, params) => {
    routeNetworkEvent(state, method, params as Record<string, unknown>);
  });
  dbg.on('detach', () => {
    if (states.get(wc.id) === state) states.delete(wc.id);
  });
  states.set(wc.id, state);
  return state;
}

function emit(state: DebugState, event: NetworkEventLike): void {
  for (const listener of state.networkListeners) {
    try {
      listener(event);
    } catch {
      // listeners must not break CDP message routing
    }
  }
}

function routeNetworkEvent(state: DebugState, method: string, params: Record<string, unknown>): void {
  switch (method) {
    case 'Network.requestWillBeSent': {
      const request = params['request'] as { url?: string; method?: string } | undefined;
      const requestId = params['requestId'];
      const timestamp = params['timestamp'];
      if (typeof requestId !== 'string' || typeof timestamp !== 'number') return;
      state.requests.set(requestId, {
        url: request?.url ?? '',
        method: request?.method ?? 'GET',
        resourceType: typeof params['type'] === 'string' ? params['type'] : 'Other',
        startedMs: timestamp * 1000,
        statusCode: null,
        fromCache: false,
      });
      return;
    }
    case 'Network.responseReceived': {
      const requestId = params['requestId'];
      const response = params['response'] as
        | { status?: number; fromDiskCache?: boolean; fromMemoryCache?: boolean }
        | undefined;
      if (typeof requestId !== 'string') return;
      const pending = state.requests.get(requestId);
      if (pending === undefined || response === undefined) return;
      pending.statusCode = typeof response.status === 'number' ? response.status : null;
      pending.fromCache = response.fromDiskCache === true || response.fromMemoryCache === true;
      return;
    }
    case 'Network.loadingFinished': {
      const requestId = params['requestId'];
      const timestamp = params['timestamp'];
      if (typeof requestId !== 'string' || typeof timestamp !== 'number') return;
      const pending = state.requests.get(requestId);
      if (pending === undefined) return;
      state.requests.delete(requestId);
      emit(state, {
        url: pending.url,
        method: pending.method,
        statusCode: pending.statusCode,
        resourceType: pending.resourceType,
        atMs: Date.now(),
        durationMs: Math.max(0, Math.round(timestamp * 1000 - pending.startedMs)),
        fromCache: pending.fromCache,
        errorText: null,
      });
      return;
    }
    case 'Network.loadingFailed': {
      const requestId = params['requestId'];
      if (typeof requestId !== 'string') return;
      const pending = state.requests.get(requestId);
      if (pending === undefined) return;
      state.requests.delete(requestId);
      emit(state, {
        url: pending.url,
        method: pending.method,
        statusCode: pending.statusCode,
        resourceType: pending.resourceType,
        atMs: Date.now(),
        durationMs: null,
        fromCache: false,
        errorText: typeof params['errorText'] === 'string' ? params['errorText'] : 'failed',
      });
      return;
    }
    default:
      return;
  }
}

function send<T>(state: DebugState, method: string, params?: Record<string, unknown>): Promise<T> {
  const run = state.queue.then(
    () => state.dbg.sendCommand(method, params) as Promise<T>,
    () => state.dbg.sendCommand(method, params) as Promise<T>,
  );
  state.queue = run.catch(() => undefined);
  return run;
}

function contentsFor(webContentsId: number): Electron.WebContents {
  const wc = webContents.fromId(webContentsId);
  if (wc === undefined || wc.isDestroyed()) throw new Error('web contents not found');
  return wc;
}

export function createBrowserToolsAdapter(): BrowserToolsPort {
  return {
    async executeJavaScript(webContentsId, code): Promise<unknown> {
      return contentsFor(webContentsId).executeJavaScript(code, false);
    },

    async captureFullPage(webContentsId): Promise<ScreenshotBytes> {
      const state = ensureState(contentsFor(webContentsId));
      await send(state, 'Page.enable');
      const metrics = await send<{
        cssContentSize?: { width: number; height: number };
        contentSize: { width: number; height: number };
      }>(state, 'Page.getLayoutMetrics');
      const size = metrics.cssContentSize ?? metrics.contentSize;
      const width = Math.max(1, Math.ceil(size.width));
      // Chrome caps very tall captures; clamp to keep memory bounded.
      const height = Math.min(30_000, Math.max(1, Math.ceil(size.height)));
      const shot = await send<{ data: string }>(state, 'Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width, height, scale: 1 },
      });
      return { pngBase64: shot.data, width, height };
    },

    async applyDeviceProfile(webContentsId, profile: DeviceProfileSpec): Promise<void> {
      const wc = contentsFor(webContentsId);
      const state = ensureState(wc);
      if (profile.id === 'native' || profile.width === null || profile.height === null) {
        await send(state, 'Emulation.clearDeviceMetricsOverride');
        await send(state, 'Emulation.setTouchEmulationEnabled', { enabled: false });
        return;
      }
      await send(state, 'Emulation.setDeviceMetricsOverride', {
        width: profile.width,
        height: profile.height,
        deviceScaleFactor: profile.deviceScaleFactor,
        mobile: profile.mobile,
        screenWidth: profile.width,
        screenHeight: profile.height,
      });
      await send(state, 'Emulation.setTouchEmulationEnabled', {
        enabled: profile.touch,
        maxTouchPoints: profile.touch ? 5 : 0,
      });
      if (profile.platform !== '') {
        await send(state, 'Emulation.setUserAgentOverride', {
          userAgent: wc.getUserAgent(),
          platform: profile.platform,
        });
      }
    },

    async startNetworkCapture(webContentsId, onEvent): Promise<() => void> {
      const state = ensureState(contentsFor(webContentsId));
      state.networkListeners.add(onEvent);
      if (state.networkListeners.size === 1) {
        await send(state, 'Network.enable', {
          maxTotalBufferSize: 10_000_000,
          maxResourceBufferSize: 1_000_000,
        });
      }
      let stopped = false;
      return () => {
        if (stopped) return;
        stopped = true;
        state.networkListeners.delete(onEvent);
        if (state.networkListeners.size === 0) {
          void send(state, 'Network.disable').catch(() => undefined);
        }
      };
    },
  };
}
