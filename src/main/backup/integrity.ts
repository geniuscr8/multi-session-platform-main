import { join } from 'node:path';
import { AppError } from '../../shared/errors.js';
import type { IntegrityReport } from '../../shared/types.js';
import type { AuditHook } from '../ipc/handler.js';
import type { ClockPort, FileSystemPort, RandomSource } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import { readEncrypted } from '../security/envelope.js';
import type { BackupService } from './autoBackup.js';
import { bundleChecksum } from './bundle.js';
import {
  createStoreDescriptors,
  type HealableStore,
  type SelfHealService,
  type StoreDescriptor,
} from './selfHeal.js';

/**
 * Integrity check (plan Phase 28): stores, backups, and partitions —
 * with an orphan finder guarded by the heal-report lockout
 * (`ORPHAN_CLEANUP_BLOCKED` after data loss until the user dismisses
 * the heal report and re-runs the check).
 */
export interface IntegrityDeps {
  fs: FileSystemPort;
  random: RandomSource;
  clock: ClockPort;
  logger: Logger;
  paths: AppPaths;
  audit: AuditHook;
  backup: BackupService;
  heal: SelfHealService;
  descriptors: StoreDescriptor[];
  getKeyForStore: (store: HealableStore) => Uint8Array;
  getPartitionKeys: () => Promise<string[]>;
}

const ALLOWED_ROOT_ENTRIES = new Set([
  'master.keyhdr',
  'master.keyhdr.new',
  'accounts.json',
  'groups.json',
  'config.json',
  'workspaces.json',
  'templates.json',
  'accounts.enc',
  'groups.enc',
  'config.enc',
  'workspaces.enc',
  'templates.enc',
  'last-session.enc',
  'security-events.json',
  '.lock',
  'audit',
  'transactions',
  'Partitions',
  'Backups',
  'favicons',
  'adblock',
  'crashes',
  'logs',
]);

function isAllowedRootEntry(name: string): boolean {
  if (ALLOWED_ROOT_ENTRIES.has(name)) return true;
  if (/\.enc(?:\.bak\.\d+|\.corrupt\..*|\.failed\..*)?$/.test(name)) return true;
  if (/\.json(?:\.bak\.\d+|\.corrupt\..*)?$/.test(name)) return true;
  if (name.endsWith('.tmp')) return true;
  return false;
}

export class IntegrityService {
  private cached: IntegrityReport | null = null;
  private dataLossAcknowledged = false;

  constructor(private readonly deps: IntegrityDeps) {}

  static descriptors(paths: AppPaths, clock: ClockPort): StoreDescriptor[] {
    return createStoreDescriptors(paths, clock);
  }

  private async directorySize(dir: string): Promise<number> {
    const { fs } = this.deps;
    if (!(await fs.exists(dir))) return 0;
    let total = 0;
    const walk = async (current: string): Promise<void> => {
      const entries = await fs.readdir(current).catch(() => [] as string[]);
      for (const entry of entries) {
        const path = join(current, entry);
        const info = await fs.stat(path).catch(() => null);
        if (info === null) continue;
        // stat() on a directory succeeds too; distinguish via readdir probe.
        const children = await fs.readdir(path).catch(() => null);
        if (children !== null) {
          await walk(path);
        } else {
          total += info.size;
        }
      }
    };
    await walk(dir);
    return total;
  }

  private async storeStatus(descriptor: StoreDescriptor): Promise<IntegrityReport['stores'][number]> {
    const { fs } = this.deps;
    if (!(await fs.exists(descriptor.encFile))) {
      return { store: descriptor.name, status: 'missing' };
    }
    try {
      const key = this.deps.getKeyForStore(descriptor.name);
      const plaintext = await readEncrypted(descriptor.encFile, descriptor.keyId, key, {
        fs,
        random: this.deps.random,
      });
      if (plaintext === null) return { store: descriptor.name, status: 'missing' };
      const text = new TextDecoder().decode(plaintext);
      if (!descriptor.validateText(text)) return { store: descriptor.name, status: 'corrupt' };
    } catch {
      return { store: descriptor.name, status: 'corrupt' };
    }
    const healed = this.deps.heal.lastReport.events.some((e) => e.store === descriptor.name);
    return { store: descriptor.name, status: healed ? 'healed' : 'ok' };
  }

  async runIntegrityCheck(): Promise<IntegrityReport> {
    const { fs, paths, clock, backup, heal, audit } = this.deps;
    const warnings: string[] = [];

    const stores: IntegrityReport['stores'] = [];
    let storesBytes = 0;
    for (const descriptor of this.deps.descriptors) {
      stores.push(await this.storeStatus(descriptor));
      storesBytes += await fs.fileSize(descriptor.encFile).catch(() => 0);
      if (await fs.exists(descriptor.plainFile)) {
        warnings.push(`plaintext-leftover:${descriptor.name}`);
      }
    }

    const backupStatuses: IntegrityReport['backups'] = [];
    let backupsBytes = 0;
    for (const entry of await backup.list()) {
      backupsBytes += entry.size;
      let status: 'ok' | 'corrupt' = 'ok';
      try {
        const bytes = await fs.readBytes(join(paths.backupsDir, entry.filename));
        if (bundleChecksum(bytes) !== entry.checksum) status = 'corrupt';
      } catch {
        status = 'corrupt';
      }
      if (status === 'corrupt') warnings.push(`backup-corrupt:${entry.filename}`);
      backupStatuses.push({ filename: entry.filename, status });
    }

    const referenced = new Set(await this.deps.getPartitionKeys().catch(() => [] as string[]));
    const partitions: IntegrityReport['partitions'] = [];
    let partitionsBytes = 0;
    const partitionNames = await fs.readdir(paths.partitionsDir).catch(() => [] as string[]);
    for (const name of partitionNames) {
      const sizeBytes = await this.directorySize(join(paths.partitionsDir, name));
      partitionsBytes += sizeBytes;
      partitions.push({
        partitionKey: name,
        orphan: !referenced.has(name),
        sizeBytes,
      });
    }
    const orphanCount = partitions.filter((p) => p.orphan).length;
    if (orphanCount > 0) warnings.push(`orphan-partitions:${orphanCount}`);

    const rootEntries = await fs.readdir(paths.dataDir).catch(() => [] as string[]);
    for (const entry of rootEntries) {
      if (!isAllowedRootEntry(entry)) warnings.push(`unexpected-file:${entry}`);
    }

    const healEvents = heal.lastReport.events;
    const dataLoss = healEvents.some((e) => e.dataLoss);
    if (dataLoss) this.dataLossAcknowledged = false;

    const report: IntegrityReport = {
      runAt: clock.nowIso(),
      stores,
      backups: backupStatuses,
      partitions,
      warnings,
      healEvents,
      dataLoss,
      sizes: {
        storesBytes,
        backupsBytes,
        partitionsBytes,
        totalBytes: storesBytes + backupsBytes + partitionsBytes,
      },
    };
    this.cached = report;
    audit.record('integrity.check', null, { count: warnings.length });
    return report;
  }

  /** Cached report; synthesizes a heal-only report before the first run. */
  getReport(): IntegrityReport {
    if (this.cached !== null) return this.cached;
    const healEvents = this.deps.heal.lastReport.events;
    return {
      runAt: this.deps.heal.lastReport.at,
      stores: [],
      backups: [],
      partitions: [],
      warnings: [],
      healEvents,
      dataLoss: healEvents.some((e) => e.dataLoss),
      sizes: { storesBytes: 0, backupsBytes: 0, partitionsBytes: 0, totalBytes: 0 },
    };
  }

  dismissHealReport(): void {
    this.deps.heal.dismissReport();
    this.dataLossAcknowledged = true;
  }

  private cleanupBlocked(): boolean {
    if (this.deps.heal.hasUndismissedReport()) return true;
    if (this.cached?.dataLoss === true && !this.dataLossAcknowledged) return true;
    return false;
  }

  async cleanOrphans(): Promise<{ deleted: string[] }> {
    if (this.cleanupBlocked()) throw new AppError('ORPHAN_CLEANUP_BLOCKED');
    const report = this.cached ?? (await this.runIntegrityCheck());
    if (this.cleanupBlocked()) throw new AppError('ORPHAN_CLEANUP_BLOCKED');
    const deleted: string[] = [];
    for (const partition of report.partitions) {
      if (!partition.orphan) continue;
      await this.deps.fs.removeRecursive(
        join(this.deps.paths.partitionsDir, partition.partitionKey),
      );
      deleted.push(partition.partitionKey);
    }
    if (deleted.length > 0) {
      await this.runIntegrityCheck();
    }
    return { deleted };
  }
}
