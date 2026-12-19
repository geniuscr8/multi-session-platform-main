import type { DiagnosticsSnapshot } from '../../shared/types.js';
import type { AppPort, ClockPort } from '../platform/types.js';
import type { RecoveryRegistry } from '../accounts/recovery.js';
import type { HotkeyManager } from '../system/hotkeys.js';
import type { Perf } from '../system/perf.js';
import type { WindowRegistry } from '../windows/registry.js';
import type { IntegrityService } from '../backup/integrity.js';
import type { BackupService } from '../backup/autoBackup.js';
import type { AdblockService } from './adblock.js';
import type { HealthScheduler } from '../sessions/health.js';

/**
 * Diagnostics snapshot (plan Phase 29): live operational state with
 * strict redaction — counts and statuses only, never account labels,
 * IDs, partition keys, URLs, emails, or cookies.
 */
export interface DiagnosticsDeps {
  app: AppPort;
  perf: Perf;
  registry: WindowRegistry;
  recovery: RecoveryRegistry;
  integrity: IntegrityService;
  backup: BackupService;
  hotkeys: HotkeyManager;
  healthScheduler: HealthScheduler | null;
  adblock: AdblockService;
  clock: ClockPort;
  startedAtMs: number;
  electronVersion: string;
  nodeVersion: string;
  counts: () => Promise<{ accounts: number; groups: number }>;
  getUpdateStatus: () => string;
}

export class DiagnosticsService {
  constructor(private readonly deps: DiagnosticsDeps) {}

  async getSnapshot(): Promise<DiagnosticsSnapshot> {
    const { app, perf, registry, integrity, backup, hotkeys, healthScheduler, adblock, clock } =
      this.deps;
    const memory = perf.measureMemory();
    const report = integrity.getReport();
    const backups = await backup.list().catch(() => []);
    const counts = await this.deps.counts().catch(() => ({ accounts: 0, groups: 0 }));
    const adblockStatus = await adblock.getStatus().catch(() => ({
      listsCached: false,
      lastRefreshMs: null,
    }));

    const warnings: string[] = [...report.warnings];
    for (const failure of hotkeys.lastFailures) {
      warnings.push(`hotkey-failed:${failure.name}`);
    }

    const verified = backups.filter((b) => b.verifiedAt !== null);
    return {
      version: app.getVersion(),
      electron: this.deps.electronVersion,
      node: this.deps.nodeVersion,
      packaged: app.isPackaged(),
      uptimeSeconds: Math.max(0, Math.round(clock.monotonicMs() - this.deps.startedAtMs) / 1000),
      memoryTotalMb: memory.totalMb,
      memoryByType: memory.byType,
      openSessions: registry.size(),
      accountsCount: counts.accounts,
      groupsCount: counts.groups,
      stores: report.stores.map((s) => ({ name: s.store, status: s.status })),
      backups: {
        count: backups.length,
        lastCreatedAt: backups[0]?.createdAt ?? null,
        lastVerifiedAt:
          verified.length > 0
            ? verified.map((b) => b.verifiedAt ?? '').sort().at(-1) ?? null
            : null,
      },
      partitions: {
        count: report.partitions.length,
        orphans: report.partitions.filter((p) => p.orphan).length,
      },
      hotkeys: {
        bindings: hotkeys.getBindings(),
        failures: hotkeys.lastFailures,
      },
      health: {
        lastRunAt:
          healthScheduler?.lastRunAtMs != null
            ? new Date(healthScheduler.lastRunAtMs).toISOString()
            : null,
        nextRunAt:
          healthScheduler?.nextRunAtMs() != null
            ? new Date(healthScheduler.nextRunAtMs() as number).toISOString()
            : null,
      },
      update: { status: this.deps.getUpdateStatus() },
      adblock: adblockStatus,
      recoveryRequired: this.deps.recovery.isRequired(),
      warnings,
    };
  }
}
