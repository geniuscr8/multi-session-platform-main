import { describe, expect, it } from 'vitest';
import { createPerf } from '../../../src/main/system/perf.js';
import { FakeApp, FakeClock } from '../../helpers/fakes.js';

describe('perf measurements (plan Phase 8)', () => {
  it('measures startup from ready to dashboard load', () => {
    const clock = new FakeClock();
    const perf = createPerf({ app: new FakeApp(), clock });
    expect(perf.measureStartup()).toBeNull();
    perf.markReady(); // monotonic 1000
    expect(perf.measureStartup()).toEqual({ durationMs: 1000 });
  });

  it('aggregates memory by process type', () => {
    const app = new FakeApp();
    app.metrics = [
      { type: 'Browser', memoryMb: 120 },
      { type: 'Tab', memoryMb: 80 },
      { type: 'Tab', memoryMb: 70 },
      { type: 'GPU', memoryMb: 30 },
    ];
    const perf = createPerf({ app, clock: new FakeClock() });
    const memory = perf.measureMemory();
    expect(memory.totalMb).toBe(300);
    expect(memory.byType).toEqual({ Browser: 120, Tab: 150, GPU: 30 });
    expect(memory.processes).toHaveLength(4);
  });
});
