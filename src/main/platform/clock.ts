import type { ClockPort } from './types.js';

export function createClock(): ClockPort {
  return {
    now: () => new Date(),
    nowIso: () => new Date().toISOString(),
    monotonicMs: () => performance.now(),
  };
}
