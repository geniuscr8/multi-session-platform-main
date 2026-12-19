import { AppError } from '../../shared/errors.js';
import type { Config, UpdateStatusInfo } from '../../shared/types.js';
import type { AuditHook } from '../ipc/handler.js';
import type { Logger } from '../system/logger.js';
import type { UpdaterPort } from '../platform/types.js';
import type { BackupService } from '../backup/autoBackup.js';

/**
 * Auto-update orchestration (plan Phase 33): check on a schedule, never
 * auto-install, verified pre-update backup before installing, skipped
 * versions remembered. Integrity relies on HTTPS + release SHA-512
 * until code signing exists (stated in SECURITY.md/RELEASE.md).
 */
export interface UpdateServiceDeps {
  updater: UpdaterPort;
  backup: BackupService;
  audit: AuditHook;
  logger: Logger;
  isUnlocked: () => boolean;
  getConfig: () => Promise<Pick<Config, 'updateCheckHours' | 'skippedVersions' | 'updateChannel'>>;
  setSkippedVersions: (versions: string[]) => Promise<void>;
  notifyAvailable?: (version: string) => void;
  tickMs?: number;
}

export class UpdateService {
  private status: UpdateStatusInfo = {
    state: 'idle',
    version: null,
    percent: null,
    error: null,
  };
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastCheckMs: number | null = null;
  private checking = false;

  constructor(private readonly deps: UpdateServiceDeps) {
    const { updater } = deps;
    updater.on('checking-for-update', () => {
      this.status = { state: 'checking', version: this.status.version, percent: null, error: null };
    });
    updater.on('update-available', (payload) => {
      const version =
        typeof payload === 'object' && payload !== null && 'version' in payload
          ? String(payload.version)
          : null;
      this.status = { state: 'available', version, percent: this.status.percent, error: null };
      void this.maybeNotify(version);
    });
    updater.on('update-not-available', () => {
      this.status = { state: 'idle', version: null, percent: null, error: null };
    });
    updater.on('download-progress', (payload) => {
      const percent =
        typeof payload === 'object' && payload !== null && 'percent' in payload
          ? Math.round(Number(payload.percent))
          : null;
      this.status = { ...this.status, state: 'downloading', percent };
    });
    updater.on('update-downloaded', (payload) => {
      const version =
        typeof payload === 'object' && payload !== null && 'version' in payload
          ? String(payload.version)
          : this.status.version;
      this.status = { state: 'ready', version, percent: 100, error: null };
    });
    updater.on('error', () => {
      this.status = { ...this.status, state: 'error', error: 'UPDATE_CHECK_FAILED' };
      this.deps.logger.warn('update.error', 'update check failed');
    });
  }

  private async maybeNotify(version: string | null): Promise<void> {
    if (version === null) return;
    const config = await this.deps.getConfig().catch(() => null);
    if (config !== null && config.skippedVersions.includes(version)) return;
    this.deps.notifyAvailable?.(version);
  }

  getStatus(): UpdateStatusInfo {
    return { ...this.status };
  }

  setChannel(channel: string): void {
    this.deps.updater.setChannel(channel === 'beta' ? 'beta' : 'latest');
  }

  async check(nowMs: number = Date.now()): Promise<UpdateStatusInfo> {
    if (!this.deps.isUnlocked() || this.checking) return this.getStatus();
    this.checking = true;
    this.lastCheckMs = nowMs;
    try {
      const config = await this.deps.getConfig().catch(() => null);
      if (config !== null) this.setChannel(config.updateChannel);
      this.status = { ...this.status, state: 'checking', error: null };
      await this.deps.updater.checkForUpdates();
    } catch {
      this.status = { ...this.status, state: 'error', error: 'UPDATE_CHECK_FAILED' };
      this.deps.logger.warn('update.error', 'update check failed');
    } finally {
      this.checking = false;
    }
    return this.getStatus();
  }

  async install(): Promise<UpdateStatusInfo> {
    if (!this.deps.isUnlocked()) throw new AppError('LOCK_APP_LOCKED');
    if (this.status.state !== 'ready') {
      throw new AppError('UPDATE_CHECK_FAILED', 'update is not downloaded yet');
    }
    try {
      await this.deps.backup.createVerified('pre-update');
    } catch {
      throw new AppError('UPDATE_BACKUP_FAILED');
    }
    this.deps.audit.record('update.install', null, {
      source: this.status.version ?? '',
    });
    this.deps.updater.quitAndInstall();
    return this.getStatus();
  }

  async skipVersion(version: string): Promise<UpdateStatusInfo> {
    const config = await this.deps.getConfig().catch(() => null);
    const current = config?.skippedVersions ?? [];
    const next = [...new Set([...current, version])].slice(-10);
    await this.deps.setSkippedVersions(next);
    return this.getStatus();
  }

  start(): void {
    if (this.timer !== null) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.deps.tickMs ?? 60_000);
    (this.timer as unknown as { unref?: () => void }).unref?.();
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(nowMs: number = Date.now()): Promise<void> {
    if (!this.deps.isUnlocked()) return;
    const config = await this.deps.getConfig().catch(() => null);
    if (config === null) return;
    if (
      this.lastCheckMs === null ||
      nowMs - this.lastCheckMs >= config.updateCheckHours * 60 * 60 * 1000
    ) {
      await this.check(nowMs);
    }
  }
}
