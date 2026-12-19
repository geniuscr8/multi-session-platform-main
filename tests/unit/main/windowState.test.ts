import { describe, expect, it } from 'vitest';
import {
  captureWindowState,
  clampToVisible,
  createWindowStateTracker,
  defaultPlacement,
} from '../../../src/main/windows/windowState.js';
import type { ScreenPort } from '../../../src/main/platform/types.js';
import type { WindowState } from '../../../src/shared/types.js';
import { FakeClock, FakeWindow } from '../../helpers/fakes.js';

class FakeScreen implements ScreenPort {
  displays = [
    { workArea: { x: 0, y: 0, width: 1920, height: 1040 } },
    { workArea: { x: 1920, y: 0, width: 1280, height: 1024 } },
  ];
  cursor = { x: 100, y: 100 };
  getAllDisplays() {
    return this.displays;
  }
  getPrimaryDisplay() {
    return this.displays[0] as (typeof this.displays)[number];
  }
  getCursorScreenPoint() {
    return this.cursor;
  }
}

const BASE: WindowState = {
  x: 100,
  y: 80,
  width: 1200,
  height: 820,
  maximized: false,
  zoomLevel: 0,
};

describe('window state capture and clamp (plan Phase 13)', () => {
  it('captures bounds, maximized, and clamped zoom', () => {
    const win = new FakeWindow({ width: 800, height: 600, title: 't' });
    win.bounds = { x: 50, y: 60, width: 900, height: 700 };
    win.maximized = true;
    win.zoom = 7;
    expect(captureWindowState(win)).toEqual({
      x: 50,
      y: 60,
      width: 900,
      height: 700,
      maximized: true,
      zoomLevel: 5,
    });
  });

  it('keeps a window whose center is visible', () => {
    const screen = new FakeScreen();
    expect(clampToVisible(BASE, screen.displays)).toEqual(BASE);
    const onSecond = { ...BASE, x: 2100, y: 100 };
    expect(clampToVisible(onSecond, screen.displays)).toEqual(onSecond);
  });

  it('recenters on the primary display when its monitor is unplugged', () => {
    const screen = new FakeScreen();
    const orphaned = { ...BASE, x: 4000, y: 3000 };
    const clamped = clampToVisible(orphaned, screen.displays);
    expect(clamped.width).toBeLessThanOrEqual(1920);
    expect(clamped.x).toBeGreaterThanOrEqual(0);
    expect(clamped.x + clamped.width).toBeLessThanOrEqual(1920);
    expect(clamped.y + clamped.height).toBeLessThanOrEqual(1040);
  });

  it('never returns a window larger than its display', () => {
    const screen = new FakeScreen();
    const huge = clampToVisible({ ...BASE, x: 9999, y: 9999, width: 5000, height: 4000 }, screen.displays);
    expect(huge.width).toBeLessThanOrEqual(1920);
    expect(huge.height).toBeLessThanOrEqual(1040);
  });

  it('defaults first-open placement centered on the cursor display', () => {
    const screen = new FakeScreen();
    screen.cursor = { x: 2500, y: 100 };
    const placement = defaultPlacement(screen);
    expect(placement.x).toBeGreaterThanOrEqual(1920);
    expect(placement.width).toBe(1200);
    expect(placement.height).toBe(820);
  });
});

describe('window state tracker', () => {
  function makeTracker() {
    const screen = new FakeScreen();
    const clock = new FakeClock();
    const saved: Array<{ id: string; state: WindowState }> = [];
    const timers: Array<{ fn: () => void; ms: number }> = [];
    const tracker = createWindowStateTracker({
      screen,
      clock,
      save: (id, state) => {
        saved.push({ id, state });
        return Promise.resolve();
      },
      schedule: (fn, ms) => {
        timers.push({ fn, ms });
        return timers.length;
      },
      cancel: () => undefined,
    });
    return { screen, clock, saved, timers, tracker };
  }

  it('debounces resize saves at 400ms', async () => {
    const { saved, timers, tracker } = makeTracker();
    const win = new FakeWindow({ width: 800, height: 600, title: 't' });
    tracker.attach(win, 'acc-1');
    win.bounds = { x: 300, y: 200, width: 1000, height: 700 };
    win.emitEvent('resize');
    expect(timers).toHaveLength(1);
    expect(timers[0]?.ms).toBe(400);
    expect(saved).toHaveLength(0);
    timers[0]?.fn();
    await Promise.resolve();
    expect(saved).toEqual([{ id: 'acc-1', state: { ...BASE, x: 300, y: 200, width: 1000, height: 700 } }]);
  });

  it('saves synchronously on close', async () => {
    const { saved, tracker } = makeTracker();
    const win = new FakeWindow({ width: 800, height: 600, title: 't' });
    win.bounds = { x: 10, y: 10, width: 800, height: 600 };
    tracker.attach(win, 'acc-1');
    win.close();
    // persistNow is fire-and-forget async save; flush microtasks.
    await Promise.resolve();
    expect(saved).toHaveLength(1);
    expect(saved[0]?.state.x).toBe(10);
  });

  it('resets zoom on Ctrl+0', async () => {
    const { saved, tracker } = makeTracker();
    const win = new FakeWindow({ width: 800, height: 600, title: 't' });
    win.zoom = 2;
    tracker.attach(win, 'acc-1');
    expect(win.emitBeforeInput({ key: '0', control: true, meta: false, alt: false })).toBe(true);
    expect(win.zoom).toBe(0);
    await Promise.resolve();
    expect(saved[0]?.state.zoomLevel).toBe(0);
  });
});
