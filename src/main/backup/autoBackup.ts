import { join } from 'node:path';
import { AppError } from '../../shared/errors.js';
import type { Account, AuditRecord, Config, Group } from '../../shared/types.js';
import { writeAtomic, writeAtomicBytes } from '../accounts/atomicWrite.js';
import type { AuditHook } from '../ipc/handler.js';
import type { ClockPort, FileSystemPort, RandomSource } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import {
  ARGON2ID_BASELINE,
  type KdfPort,
  type KdfParams,
} from '../security/masterKeyHeader.js';
import {
  bundleChecksum,
  decryptBundleBytes,
  encryptBundleBytes,
  parseBundle,
  type BackupInfo,
  type BackupKind,
  type BackupManifest,
  type BackupPayload,
} from './bundle.js';

/**
 * Backup service (plan Phases 24–25): automatic encrypted backups with
 * retention, verification, quarantine sweep, manual exports, and the
 * decrypt helper the restore service builds on.
 */
export interface BackupServiceDeps {
  fs: FileSystemPort;
  random: RandomSource;
  clock: ClockPort;
  logger: Logger;
  paths: AppPaths;
  audit: AuditHook;
  kdf: KdfPort;
  getAppVersion: () => string;
  /** Auto-backup key from the key cache; throws while locked. */
  getAutoKey: () => Uint8Array;
  getAccounts: () => Promise<Account[]>;
  getGroups: () => Promise<Group[]>;
  getConfig: () => Promise<Config>;
  getAuditRecords: () => Promise<AuditRecord[] | null>;
  notifyBackupFailed?: () => void;
}

const FILENAME_PATTERN = /^bk-[0-9a-f]{32}\.msbackup$/;

export function isBackupFilename(filename: string): boolean {
  return FILENAME_PATTERN.test(filename);
}

function manifestPath(paths: AppPaths): string {
  return join(paths.backupsDir, 'manifest.json');
}

export class BackupService {
  constructor(private readonly deps: BackupServiceDeps) {}

  private async readManifestEntries(): Promise<BackupInfo[]> {
    const { fs, paths } = this.deps;
    const file = manifestPath(paths);
    if (!(await fs.exists(file))) return [];
    try {
      const parsed = JSON.parse(await fs.readText(file)) as unknown;
      if (!Array.isArray(parsed)) return [];
      return parsed.filter(
        (e): e is BackupInfo =>
          typeof e === 'object' && e !== null && typeof (e as BackupInfo).filename === 'string',
      );
    } catch {
      return [];
    }
  }

  private async writeManifestEntries(entries: BackupInfo[]): Promise<void> {
    await this.deps.fs.mkdir(this.deps.paths.backupsDir);
    const sorted = [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    await writeAtomic(this.deps.fs, manifestPath(this.deps.paths), `${JSON.stringify(sorted, null, 2)}\n`);
  }

  async list(): Promise<BackupInfo[]> {
    return this.readManifestEntries();
  }

  private async buildPayload(): Promise<BackupPayload> {
    const [accounts, groups, config, auditLog] = await Promise.all([
      this.deps.getAccounts(),
      this.deps.getGroups(),
      this.deps.getConfig(),
      this.deps.getAuditRecords().catch(() => null),
    ]);
    return { accounts, groups, config, auditLog };
  }

  private randomFilename(): string {
    const hex = [...this.deps.random.bytes(16)]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `bk-${hex}.msbackup`;
  }

  /**
   * Create a backup file and register it in the manifest.
   * kind 'manual' derives its key from the export password instead of the ARK.
   */
  async create(kind: BackupKind, password?: string): Promise<BackupInfo> {
    const { fs, random, clock, paths } = this.deps;
    const payload = await this.buildPayload();

    let key: Uint8Array;
    let kdf: BackupManifest['kdf'];
    if (kind === 'manual' || kind === 'export') {
      if (password === undefined || password.length < 12) {
        throw new AppError('LOCK_PASSWORD_WEAK', 'export password must be at least 12 characters');
      }
      const salt = random.bytes(16);
      const params: KdfParams = { ...ARGON2ID_BASELINE, outputBytes: 32 };
      key = await this.deps.kdf.derive(password.normalize('NFC'), salt, params);
      kdf = {
        algorithm: 'argon2id',
        memoryKiB: params.memoryKiB,
        iterations: params.iterations,
        parallelism: params.parallelism,
        salt: Buffer.from(salt).toString('base64'),
      };
    } else {
      key = this.deps.getAutoKey();
      kdf = { algorithm: 'none' };
    }

    const filename = this.randomFilename();
    const bytes = encryptBundleBytes(payload, {
      kind,
      appVersion: this.deps.getAppVersion(),
      createdAt: clock.nowIso(),
      key,
      kdf,
      iv: random.bytes(12),
    });

    await fs.mkdir(paths.backupsDir);
    const finalPath = join(paths.backupsDir, filename);
    await writeAtomicBytes(fs, finalPath, bytes);

    const parsed = parseBundle(bytes);
    const info: BackupInfo = {
      filename,
      kind,
      createdAt: parsed.manifest.createdAt,
      size: bytes.length,
      checksum: parsed.manifest.checksum,
      verifiedAt: null,
    };
    const entries = await this.readManifestEntries();
    entries.push(info);
    await this.writeManifestEntries(entries);
    return info;
  }

  /** Create + verify + mark verifiedAt (the Phase 25 post-write check). */
  async createVerified(kind: BackupKind, password?: string): Promise<BackupInfo> {
    const info = kind === 'manual' || kind === 'export'
      ? await this.create(kind, password)
      : await this.create(kind);
    const verdict = await this.verify(info.filename, password);
    if (!verdict.valid) {
      this.deps.audit.record('backup.failed', null, { code: verdict.reason ?? 'BACKUP_CHECKSUM_MISMATCH' });
      throw new AppError('BACKUP_CHECKSUM_MISMATCH', verdict.reason ?? 'backup verification failed');
    }
    const entries = await this.readManifestEntries();
    const updated = entries.map((e) =>
      e.filename === info.filename ? { ...e, verifiedAt: this.deps.clock.nowIso() } : e,
    );
    await this.writeManifestEntries(updated);
    return updated.find((e) => e.filename === info.filename) ?? info;
  }

  private backupPath(filename: string): string {
    if (!isBackupFilename(filename)) {
      throw new AppError('IPC_PAYLOAD_INVALID', 'invalid backup filename');
    }
    return join(this.deps.paths.backupsDir, filename);
  }

  async verify(filename: string, password?: string): Promise<{ valid: boolean; reason?: string }> {
    try {
      const bytes = await this.deps.fs.readBytes(this.backupPath(filename));
      const key = await this.keyForFile(filename, password);
      decryptBundleBytes(bytes, key);
      return { valid: true };
    } catch (error) {
      return {
        valid: false,
        reason: error instanceof AppError ? error.code : 'BACKUP_READ_FAILED',
      };
    }
  }

  /** Decrypt a backup (auto via ARK, manual via password). */
  async decryptFile(
    filename: string,
    password?: string,
  ): Promise<{ manifest: BackupManifest; payload: BackupPayload }> {
    const bytes = await this.deps.fs.readBytes(this.backupPath(filename));
    const key = await this.keyForFile(filename, password, bytes);
    return decryptBundleBytes(bytes, key);
  }

  private async keyForFile(
    filename: string,
    password?: string,
    bytes?: Uint8Array,
  ): Promise<Uint8Array> {
    const fileBytes = bytes ?? (await this.deps.fs.readBytes(this.backupPath(filename)));
    const parsed = parseBundle(fileBytes);
    const manifestKind = parsed.manifest.kind;
    const kdf = parsed.manifest.kdf;
    if (manifestKind === 'manual' || manifestKind === 'export') {
      if (password === undefined) throw new AppError('TRANSFER_PASSWORD_WRONG');
      if (kdf.algorithm !== 'argon2id') throw new AppError('BACKUP_READ_FAILED');
      const params: KdfParams = {
        memoryKiB: kdf.memoryKiB,
        iterations: kdf.iterations,
        parallelism: kdf.parallelism,
        outputBytes: 32,
      };
      return this.deps.kdf.derive(
        password.normalize('NFC'),
        new Uint8Array(Buffer.from(kdf.salt, 'base64')),
        params,
      );
    }
    return this.deps.getAutoKey();
  }

  async delete(filename: string): Promise<void> {
    const path = this.backupPath(filename);
    await this.deps.fs.remove(path).catch(() => undefined);
    const entries = (await this.readManifestEntries()).filter((e) => e.filename !== filename);
    await this.writeManifestEntries(entries);
  }

  /** Checksum-only sweep: quarantine tampered backups. */
  async sweepQuarantine(): Promise<{ checked: number; quarantined: string[] }> {
    const { fs, paths, clock } = this.deps;
    const entries = await this.readManifestEntries();
    const quarantined: string[] = [];
    const kept: BackupInfo[] = [];
    for (const entry of entries) {
      const file = join(paths.backupsDir, entry.filename);
      const ok = await (async (): Promise<boolean> => {
        try {
          const bytes = await fs.readBytes(file);
          return bundleChecksum(bytes) === entry.checksum;
        } catch {
          return false;
        }
      })();
      if (ok) {
        kept.push(entry);
        continue;
      }
      const quarantineDir = join(paths.backupsDir, 'quarantine');
      await fs.mkdir(quarantineDir);
      await fs.rename(file, join(quarantineDir, entry.filename)).catch(() => undefined);
      quarantined.push(entry.filename);
      this.deps.audit.record('backup.quarantine', null, { source: entry.filename });
    }
    if (quarantined.length > 0) await this.writeManifestEntries(kept);
    void clock;
    return { checked: entries.length, quarantined };
  }

  /** Retention: keep newest N, never prune a backup younger than 24h. */
  async enforceRetention(retention: number): Promise<void> {
    const { fs, paths, clock } = this.deps;
    const entries = await this.readManifestEntries();
    const sorted = [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const nowMs = clock.now().getTime();
    const keep = new Set<string>();
    sorted.forEach((entry, index) => {
      const ageMs = nowMs - Date.parse(entry.createdAt);
      if (index < retention || ageMs < 24 * 60 * 60 * 1000) keep.add(entry.filename);
    });
    const removed = sorted.filter((e) => !keep.has(e.filename));
    for (const entry of removed) {
      await fs.remove(join(paths.backupsDir, entry.filename)).catch(() => undefined);
    }
    if (removed.length > 0) {
      await this.writeManifestEntries(sorted.filter((e) => keep.has(e.filename)));
    }
  }
}


/**
 * Periodic automatic backups (plan Phase 24): checked every 5 minutes
 * while unlocked; skipped while locked or disabled. Failures audit and
 * notify at most once per failed run.
 */
export interface AutoBackupSchedulerDeps {
  service: BackupService;
  isUnlocked: () => boolean;
  getConfig: () => Promise<
    Pick<Config, 'backupEnabled' | 'backupIntervalHours' | 'backupRetention'>
  >;
  logger: Logger;
  audit: AuditHook;
  notifyFailed?: () => void;
  tickMs?: number;
}

export class AutoBackupScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private stopped = true;
  private lastRunMs = 0;

  constructor(private readonly deps: AutoBackupSchedulerDeps) {}

  start(): void {
    if (this.timer !== null) return;
    this.stopped = false;
    void this.tick();
    this.timer = setInterval(() => {
      void this.tick();
    }, this.deps.tickMs ?? 5 * 60 * 1000);
    (this.timer as unknown as { unref?: () => void }).unref?.();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  async tick(nowMs: number = Date.now()): Promise<boolean> {
    if (this.running || this.stopped || !this.deps.isUnlocked()) return false;
    const config = await this.deps.getConfig().catch(() => null);
    if (config === null || !config.backupEnabled) return false;
    if (nowMs - this.lastRunMs < config.backupIntervalHours * 60 * 60 * 1000 && this.lastRunMs !== 0) {
      return false;
    }
    this.running = true;
    try {
      await this.deps.service.createVerified('auto');
      await this.deps.service.enforceRetention(config.backupRetention);
      this.deps.audit.record('backup.create', null, {});
      this.lastRunMs = nowMs;
      return true;
    } catch (error) {
      this.deps.logger.warn('backup.auto', 'automatic backup failed', {
        message: error instanceof Error ? error.message : 'unknown',
      });
      this.deps.audit.record('backup.failed', null, {
        code: error instanceof Error && 'code' in error ? String((error as { code: unknown }).code) : 'BACKUP_WRITE_FAILED',
      });
      this.deps.notifyFailed?.();
      return false;
    } finally {
      this.running = false;
    }
  }
}
