import type { WindowState } from '../../shared/types.js';
import type { ClockPort, DisplayLike, ScreenPort, WindowHandle } from '../platform/types.js';

/**
 * Window geometry persistence (plan Phase 13): capture bounds/maximized/
 * zoom, clamp to visible work areas (unplugged-monitor safety), debounce
 * saves, save synchronously on close, restore on open.
 */
export interface WindowStateTrackerDeps {
  screen: ScreenPort;
  clock: ClockPort;
  save: (accountId: string, state: WindowState) => Promise<void>;
  debounceMs?: number;
  schedule?: (fn: () => void, ms: number) => unknown;
  cancel?: (handle: unknown) => void;
}

export const WINDOW_DEFAULTS = { width: 1200, height: 820 } as const;

const defaultSchedule = (fn: () => void, ms: number): unknown => {
  const timer = setTimeout(fn, ms);
  (timer as unknown as { unref?: () => void }).unref?.();
  return timer;
};

function clampZoom(level: number): number {
  return Math.min(5, Math.max(-5, level));
}

export function captureWindowState(win: WindowHandle): WindowState {
  const bounds = win.getBounds();
  return {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.max(400, Math.round(bounds.width)),
    height: Math.max(300, Math.round(bounds.height)),
    maximized: win.isMaximized(),
    zoomLevel: clampZoom(win.getZoomLevel()),
  };
}

function pointInWorkArea(x: number, y: number, displays: DisplayLike[]): boolean {
  return displays.some(
    (d) =>
      x >= d.workArea.x &&
      x < d.workArea.x + d.workArea.width &&
      y >= d.workArea.y &&
      y < d.workArea.y + d.workArea.height,
  );
}

/**
 * If the window center is outside every work area (e.g. its monitor was
 * unplugged), recenter on the primary display clamped to its work area.
 */
export function clampToVisible(state: WindowState, displays: DisplayLike[]): WindowState {
  const primary = displays[0];
  if (primary === undefined || displays.length === 0) return state;
  const centerX = state.x + state.width / 2;
  const centerY = state.y + state.height / 2;
  if (pointInWorkArea(centerX, centerY, displays)) return state;

  const area = primary.workArea;
  const width = Math.min(state.width, area.width);
  const height = Math.min(state.height, area.height);
  return {
    ...state,
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.round(area.y + (area.height - height) / 2),
    width: Math.max(400, width),
    height: Math.max(300, height),
  };
}

/** Default first-open placement: centered on the display under the cursor. */
export function defaultPlacement(screen: ScreenPort): { x: number; y: number; width: number; height: number } {
  const { width, height } = WINDOW_DEFAULTS;
  const displays = screen.getAllDisplays();
  const cursor = screen.getCursorScreenPoint();
  const display =
    displays.find(
      (d) =>
        cursor.x >= d.workArea.x &&
        cursor.x < d.workArea.x + d.workArea.width &&
        cursor.y >= d.workArea.y &&
        cursor.y < d.workArea.y + d.workArea.height,
    ) ?? screen.getPrimaryDisplay();
  const area = display.workArea;
  return {
    x: Math.round(area.x + Math.max(0, (area.width - width) / 2)),
    y: Math.round(area.y + Math.max(0, (area.height - height) / 2)),
    width: Math.min(width, area.width),
    height: Math.min(height, area.height),
  };
}

export interface WindowStateTracker {
  attach(win: WindowHandle, accountId: string): void;
}

export function createWindowStateTracker(deps: WindowStateTrackerDeps): WindowStateTracker {
  const debounceMs = deps.debounceMs ?? 400;
  const schedule = deps.schedule ?? defaultSchedule;
  const cancel =
    deps.cancel ??
    ((handle: unknown): void => {
      clearTimeout(handle as ReturnType<typeof setTimeout>);
    });

  return {
    attach(win, accountId) {
      let timer: unknown = null;
      let lastMaximizeChangeMs = Number.NEGATIVE_INFINITY;

      const persistNow = (): void => {
        if (timer !== null) {
          cancel(timer);
          timer = null;
        }
        const state = clampToVisible(captureWindowState(win), deps.screen.getAllDisplays());
        void deps.save(accountId, state).catch(() => undefined);
      };

      const scheduleSave = (): void => {
        if (deps.clock.monotonicMs() - lastMaximizeChangeMs < 100) return;
        if (timer !== null) cancel(timer);
        timer = schedule(persistNow, debounceMs);
      };

      win.onEvent('resize', scheduleSave);
      win.onEvent('move', scheduleSave);
      win.onEvent('maximize', () => {
        lastMaximizeChangeMs = deps.clock.monotonicMs();
        scheduleSave();
      });
      win.onEvent('unmaximize', () => {
        lastMaximizeChangeMs = deps.clock.monotonicMs();
        scheduleSave();
      });
      win.onZoomChanged(scheduleSave);
      win.onClosed(persistNow);
      win.onBeforeInput((input) => {
        if (input.control && input.key === '0') {
          win.setZoomLevel(0);
          persistNow();
          return true;
        }
        return false;
      });
    },
  };
}
