import { describe, expect, it } from 'vitest';
import { DiagnosticsService } from '../../../src/main/features/diagnostics.js';
import { HotkeyManager } from '../../../src/main/system/hotkeys.js';
import { FakeApp, FakeClock, FakeFileSystem, FakeHotkeyPort } from '../../helpers/fakes.js';
import { createLogger } from '../../../src/main/system/logger.js';
import { RecoveryRegistry } from '../../../src/main/accounts/recovery.js';
import { WindowRegistry } from '../../../src/main/windows/registry.js';
import { createPerf } from '../../../src/main/system/perf.js';
import type { IntegrityService } from '../../../src/main/backup/integrity.js';
import type { IntegrityReport } from '../../../src/shared/types.js';
import type { BackupService } from '../../../src/main/backup/autoBackup.js';
import type { AdblockService } from '../../../src/main/features/adblock.js';

function makeService() {
  const fs = new FakeFileSystem();
  const clock = new FakeClock();
  const logger = createLogger({ fs, clock, logsDir: '/l', userDataDir: '/d', homeDir: '/h', includeDebug: true });
  const app = new FakeApp();
  app.metrics = [
    { type: 'Browser', memoryMb: 100 },
    { type: 'Tab', memoryMb: 50 },
  ];
  const perf = createPerf({ app, clock });
  perf.markReady();
  const hotkeyPort = new FakeHotkeyPort();
  hotkeyPort.taken.add('Control+Alt+M');
  const hotkeys = new HotkeyManager({
    hotkeys: hotkeyPort,
    logger,
    onOpenDashboard: () => undefined,
    onOpenPalette: () => undefined,
  });
  hotkeys.registerAll({ openDashboard: 'Control+Alt+M', openPalette: 'Control+Alt+K' });

  const report: IntegrityReport = {
    runAt: '2026-01-01T00:00:00.000Z',
    stores: [{ store: 'accounts', status: 'ok' }],
    backups: [],
    partitions: [{ partitionKey: 'f'.repeat(32), orphan: true, sizeBytes: 10 }],
    warnings: ['orphan-partitions:1'],
    healEvents: [],
    dataLoss: false,
    sizes: { storesBytes: 1, backupsBytes: 2, partitionsBytes: 3, totalBytes: 6 },
  };

  const service = new DiagnosticsService({
    app,
    perf,
    registry: new WindowRegistry(),
    recovery: new RecoveryRegistry(),
    integrity: { getReport: () => report } as unknown as IntegrityService,
    backup: {
      list: () =>
        Promise.resolve([
          {
            filename: 'bk-a',
            kind: 'auto' as const,
            createdAt: '2026-01-01T00:00:00.000Z',
            size: 100,
            checksum: 'x',
            verifiedAt: '2026-01-01T01:00:00.000Z',
          },
        ]),
    } as unknown as BackupService,
    hotkeys,
    healthScheduler: null,
    adblock: {
      getStatus: () => Promise.resolve({ listsCached: true, lastRefreshMs: 123 }),
    } as unknown as AdblockService,
    clock,
    startedAtMs: 0,
    electronVersion: '45.0.0',
    nodeVersion: '26.0.0',
    counts: () => Promise.resolve({ accounts: 7, groups: 3 }),
    getUpdateStatus: () => 'not-configured',
  });
  return { service, hotkeys };
}

describe('diagnostics snapshot (plan Phase 29)', () => {
  it('redacts everything sensitive', async () => {
    const { service } = makeService();
    const snapshot = await service.getSnapshot();
    const json = JSON.stringify(snapshot);
    // No labels/emails/urls/ids in the aggregates we control: use marker account data via counts only.
    expect(json).not.toContain('@');
    expect(json).not.toContain('http');
    expect(json).not.toContain('f'.repeat(32)); // partition keys never appear
    expect(snapshot.accountsCount).toBe(7);
    expect(snapshot.partitions).toEqual({ count: 1, orphans: 1 });
  });

  it('surfaces hotkey failures as warnings', async () => {
    const { service } = makeService();
    const snapshot = await service.getSnapshot();
    expect(snapshot.hotkeys.failures).toHaveLength(1);
    expect(snapshot.warnings).toContain('hotkey-failed:openDashboard');
  });

  it('reports memory, backups, and adblock status', async () => {
    const { service } = makeService();
    const snapshot = await service.getSnapshot();
    expect(snapshot.memoryTotalMb).toBe(150);
    expect(snapshot.memoryByType).toEqual({ Browser: 100, Tab: 50 });
    expect(snapshot.backups.count).toBe(1);
    expect(snapshot.backups.lastVerifiedAt).toBe('2026-01-01T01:00:00.000Z');
    expect(snapshot.adblock.listsCached).toBe(true);
    expect(snapshot.update.status).toBe('not-configured');
  });
});
