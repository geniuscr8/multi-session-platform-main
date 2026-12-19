import { join } from 'node:path';
import { AppError } from '../../shared/errors.js';
import type { AuditRecord, AuditVerifyResult, Config } from '../../shared/types.js';
import { writeAtomicBytes } from '../accounts/atomicWrite.js';
import type { ClockPort, FileSystemPort, RandomSource } from '../platform/types.js';
import type { AppPaths } from '../system/paths.js';
import { ARGON2ID_BASELINE, type KdfPort } from '../security/masterKeyHeader.js';
import type { AuditLog } from '../system/auditLog.js';
import { encryptBundleBytes, type BackupPayload } from './bundle.js';

/**
 * Audit export + verification (plan Phase 30): encrypted `.msbackup`
 * exports (kind 'export', password-derived key) or plain JSON behind an
 * explicit warning in the UI; verification decrypts every record and
 * reports seq gaps/duplicates.
 */
export interface AuditExportDeps {
  auditLog: AuditLog;
  fs: FileSystemPort;
  random: RandomSource;
  clock: ClockPort;
  paths: AppPaths;
  kdf: KdfPort;
  getAppVersion: () => string;
  getConfig: () => Promise<Config>;
}

export class AuditExportService {
  constructor(private readonly deps: AuditExportDeps) {}

  async verify(): Promise<AuditVerifyResult> {
    const records = await this.deps.auditLog.readAll();
    const gaps = await this.deps.auditLog.findGaps(records);
    const seen = new Set<number>();
    const duplicates: number[] = [];
    for (const record of records) {
      if (seen.has(record.seq)) duplicates.push(record.seq);
      seen.add(record.seq);
    }
    const first = records[0];
    const last = records[records.length - 1];
    return {
      count: records.length,
      range:
        first !== undefined && last !== undefined ? { from: first.at, to: last.at } : null,
      gaps,
      duplicates,
    };
  }

  async exportEncrypted(password: string): Promise<{ path: string }> {
    if (password.length < 12) throw new AppError('LOCK_PASSWORD_WEAK');
    const { auditLog, random, clock, paths, fs } = this.deps;
    const records = await auditLog.readAll();
    const config = await this.deps.getConfig();
    const payload: BackupPayload = {
      accounts: [],
      groups: [],
      config,
      auditLog: records,
    };
    const salt = random.bytes(16);
    const key = await this.deps.kdf.derive(
      password.normalize('NFC'),
      salt,
      { ...ARGON2ID_BASELINE, outputBytes: 32 },
    );
    const bytes = encryptBundleBytes(payload, {
      kind: 'export',
      appVersion: this.deps.getAppVersion(),
      createdAt: clock.nowIso(),
      key,
      kdf: {
        algorithm: 'argon2id',
        memoryKiB: ARGON2ID_BASELINE.memoryKiB,
        iterations: ARGON2ID_BASELINE.iterations,
        parallelism: ARGON2ID_BASELINE.parallelism,
        salt: Buffer.from(salt).toString('base64'),
      },
      iv: random.bytes(12),
    });
    const filename = `audit-export-${[...random.bytes(8)].map((b) => b.toString(16).padStart(2, '0')).join('')}.msbackup`;
    await fs.mkdir(paths.backupsDir);
    const path = join(paths.backupsDir, filename);
    await writeAtomicBytes(fs, path, bytes);
    return { path };
  }

  async exportJson(): Promise<{ path: string }> {
    const { auditLog, random, clock, paths, fs } = this.deps;
    const records = await auditLog.readAll();
    const filename = `audit-export-${[...random.bytes(8)].map((b) => b.toString(16).padStart(2, '0')).join('')}.json`;
    await fs.mkdir(paths.backupsDir);
    const path = join(paths.backupsDir, filename);
    const text = `${JSON.stringify(records, null, 2)}\n`;
    await fs.writeText(path, text);
    void clock;
    return { path };
  }
}

export type { AuditRecord };
