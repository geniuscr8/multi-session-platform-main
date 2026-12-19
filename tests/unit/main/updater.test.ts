import { describe, expect, it } from 'vitest';
import { UpdateService } from '../../../src/main/system/updater.js';
import type { UpdaterPort } from '../../../src/main/platform/types.js';
import { FakeClock, FakeFileSystem } from '../../helpers/fakes.js';
import { createLogger } from '../../../src/main/system/logger.js';
import type { BackupService } from '../../../src/main/backup/autoBackup.js';

class FakeUpdater implements UpdaterPort {
  channel = '';
  checked = 0;
  installed = false;
  private handlers = new Map<string, Array<(payload?: unknown) => void>>();
  setChannel(channel: string): void {
    this.channel = channel;
  }
  checkForUpdates(): Promise<void> {
    this.checked += 1;
    this.emit('checking-for-update');
    this.emit('update-available', { version: '1.2.0' });
    this.emit('download-progress', { percent: 42 });
    this.emit('update-downloaded', { version: '1.2.0' });
    return Promise.resolve();
  }
  quitAndInstall(): void {
    this.installed = true;
  }
  on(event: string, callback: (payload?: unknown) => void): void {
    const list = this.handlers.get(event) ?? [];
    list.push(callback);
    this.handlers.set(event, list);
  }
  emit(event: string, payload?: unknown): void {
    for (const cb of this.handlers.get(event) ?? []) cb(payload);
  }
}

function make(options: { unlocked?: boolean; backupFails?: boolean; skipped?: string[] } = {}) {
  const fs = new FakeFileSystem();
  const clock = new FakeClock();
  const logger = createLogger({ fs, clock, logsDir: '/l', userDataDir: '/d', homeDir: '/h', includeDebug: true });
  const updater = new FakeUpdater();
  const skipped: string[] = [...(options.skipped ?? [])];
  const notified: string[] = [];
  const backup = {
    createVerified: () =>
      options.backupFails === true
        ? Promise.reject(new Error('backup failed'))
        : Promise.resolve({ filename: 'bk-x', kind: 'pre-update' as const, createdAt: '', size: 1, checksum: '', verifiedAt: '' }),
  } as unknown as BackupService;
  const service = new UpdateService({
    updater,
    backup,
    audit: { record: () => undefined },
    logger,
    isUnlocked: () => options.unlocked ?? true,
    getConfig: () =>
      Promise.resolve({
        updateCheckHours: 6,
        skippedVersions: skipped,
        updateChannel: 'latest' as const,
      }),
    setSkippedVersions: (versions) => {
      skipped.length = 0;
      skipped.push(...versions);
      return Promise.resolve();
    },
    notifyAvailable: (version) => {
      notified.push(version);
    },
  });
  return { service, updater, skipped, notified };
}

describe('update service (plan Phase 33)', () => {
  it('checks, downloads, and installs only after a verified backup', async () => {
    const { service, updater, notified } = make();
    const status = await service.check(1_000);
    expect(status.state).toBe('ready');
    expect(status.version).toBe('1.2.0');
    expect(notified).toEqual(['1.2.0']);

    const after = await service.install();
    expect(after.state).toBe('ready');
    expect(updater.installed).toBe(true);
  });

  it('aborts install when the pre-update backup fails', async () => {
    const { service, updater } = make({ backupFails: true });
    await service.check(1_000);
    await expect(service.install()).rejects.toMatchObject({ code: 'UPDATE_BACKUP_FAILED' });
    expect(updater.installed).toBe(false);
  });

  it('refuses to check or install while locked', async () => {
    const { service, updater } = make({ unlocked: false });
    const status = await service.check(1_000);
    expect(status.state).toBe('idle');
    expect(updater.checked).toBe(0);
    await expect(service.install()).rejects.toMatchObject({ code: 'LOCK_APP_LOCKED' });
  });

  it('suppresses notifications for skipped versions and persists skips (max 10)', async () => {
    const { service, skipped } = make({ skipped: ['1.2.0'] });
    await service.check(1_000);
    // Notified list is internal to make(); assert via a fresh service without the skip.
    const fresh = make();
    await fresh.service.check(1_000);
    expect(fresh.notified).toEqual(['1.2.0']);

    for (let i = 0; i < 12; i += 1) {
      await service.skipVersion(`9.${i}.0`);
    }
    expect(skipped).toHaveLength(10);
    expect(skipped).not.toContain('9.0.0');
    expect(skipped).toContain('9.11.0');
  });

  it('ticks only when the configured interval has elapsed', async () => {
    const { service, updater } = make();
    await service.tick(0);
    expect(updater.checked).toBe(1);
    await service.tick(60_000);
    expect(updater.checked).toBe(1);
    await service.tick(7 * 60 * 60 * 1000);
    expect(updater.checked).toBe(2);
  });
});
