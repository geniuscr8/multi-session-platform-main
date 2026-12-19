import type { AppMetrics, AppPort, ClockPort } from '../platform/types.js';

/**
 * Performance measurements (plan Phase 8): startup (app ready → dashboard
 * did-finish-load) and memory via app.getAppMetrics(). Thresholds are
 * validated on desktop hardware, not the authoring host.
 */
export interface PerfDeps {
  app: AppPort;
  clock: ClockPort;
}

export interface MemoryMeasurement {
  totalMb: number;
  byType: Record<string, number>;
  processes: AppMetrics[];
}

export interface StartupMeasurement {
  durationMs: number;
}

export function createPerf(deps: PerfDeps) {
  let readyAtMs: number | null = null;

  return {
    /** Call once when the app is ready. */
    markReady(): void {
      readyAtMs = deps.clock.monotonicMs();
    },
    /** Call after the dashboard fires did-finish-load. */
    measureStartup(): StartupMeasurement | null {
      if (readyAtMs === null) return null;
      return { durationMs: Math.round(deps.clock.monotonicMs() - readyAtMs) };
    },
    measureMemory(): MemoryMeasurement {
      const processes = deps.app.getMetrics();
      const byType: Record<string, number> = {};
      let totalMb = 0;
      for (const proc of processes) {
        byType[proc.type] = (byType[proc.type] ?? 0) + proc.memoryMb;
        totalMb += proc.memoryMb;
      }
      return { totalMb, byType, processes };
    },
  };
}

export type Perf = ReturnType<typeof createPerf>;
