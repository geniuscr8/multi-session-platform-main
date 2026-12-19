import { AppError } from '../../shared/errors.js';
import type { AuditRecord, Config } from '../../shared/types.js';
import type { ClockPort, FileSystemPort, RandomSource } from '../platform/types.js';
import type { Logger } from './logger.js';
import type { AppPaths } from './paths.js';
import { KEY_IDS, decryptEnvelope, encryptEnvelope } from '../security/encryption.js';
import {
  sanitizeAuditDetail,
  sanitizeAuditType,
  sanitizeSubjectId,
} from './auditSanitizer.js';

/**
 * Segmented append-only encrypted audit log (plan §7.9, D-06). Each
 * record is its own envelope with `seq` bound into the AAD, framed as
 * u32LE payload length + u32LE seq + envelope bytes. Segments rotate
 * at 1000 records or 512 KB and are never rewritten.
 */
export interface AuditLogDeps {
  fs: FileSystemPort;
  random: RandomSource;
  clock: ClockPort;
  logger: Logger;
  paths: AppPaths;
  getKey: () => Uint8Array;
  getConfig: () => Promise<Pick<Config, 'auditRetentionDays' | 'auditMaxEntries'>>;
  segmentMaxRecords?: number;
  segmentMaxBytes?: number;
}

export interface AuditListQuery {
  range?: 'today' | '7d' | '30d' | 'all';
  types?: string[];
  subjectId?: string | null;
  page?: number;
}

interface SegmentInfo {
  n: number;
  path: string;
  records: number;
  bytes: number;
  newestAt: string | null;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const PAGE_SIZE = 100;

function segmentPath(dir: string, n: number): string {
  return `${dir}/audit-${n}.seg`;
}

function parseSegments(names: string[]): number[] {
  const out: number[] = [];
  for (const name of names) {
    const match = /^audit-(\d+)\.seg$/.exec(name);
    if (match !== null) out.push(Number(match[1]));
  }
  return out.sort((a, b) => a - b);
}

export class AuditLog {
  private queue: Promise<unknown> = Promise.resolve();
  private segments: SegmentInfo[] | null = null;
  private lastSeq = 0;

  constructor(private readonly deps: AuditLogDeps) {}

  private key(): Uint8Array {
    try {
      return this.deps.getKey();
    } catch {
      throw new AppError('LOCK_APP_LOCKED');
    }
  }

  private segmentMaxRecords(): number {
    return this.deps.segmentMaxRecords ?? 1000;
  }

  private segmentMaxBytes(): number {
    return this.deps.segmentMaxBytes ?? 512 * 1024;
  }

  private async ensureScanned(): Promise<SegmentInfo[]> {
    if (this.segments !== null) return this.segments;
    const { fs, paths } = this.deps;
    await fs.mkdir(paths.auditDir);
    const names = await fs.readdir(paths.auditDir).catch(() => [] as string[]);
    const numbers = parseSegments(names);
    const infos: SegmentInfo[] = [];
    let maxSeq = 0;
    for (const n of numbers) {
      const path = segmentPath(paths.auditDir, n);
      const records = await this.readSegmentRecords(path);
      for (const record of records) maxSeq = Math.max(maxSeq, record.seq);
      infos.push({
        n,
        path,
        records: records.length,
        bytes: await fs.fileSize(path).catch(() => 0),
        newestAt: records.length > 0 ? (records[records.length - 1]?.at ?? null) : null,
      });
    }
    this.segments = infos;
    this.lastSeq = maxSeq;
    return infos;
  }

  private async readSegmentRecords(path: string): Promise<AuditRecord[]> {
    const { fs } = this.deps;
    if (!(await fs.exists(path))) return [];
    const key = this.key();
    const buf = Buffer.from(await fs.readBytes(path));
    const records: AuditRecord[] = [];
    let offset = 0;
    while (offset + 4 <= buf.length) {
      const length = buf.readUInt32LE(offset);
      offset += 4;
      if (length <= 0 || offset + length > buf.length) break;
      const seq = buf.readUInt32LE(offset);
      const frame = buf.subarray(offset, offset + length);
      offset += length;
      try {
        const plaintext = decryptEnvelope(frame.subarray(4), key, KEY_IDS.audit, String(seq));
        const record = JSON.parse(decoder.decode(plaintext)) as AuditRecord;
        records.push(record);
      } catch {
        // Corrupt frame: skip it; seq gap detection surfaces the loss.
        this.deps.logger.warn('audit.read', 'undecryptable audit frame skipped');
      }
    }
    return records;
  }

  private async currentSegment(): Promise<SegmentInfo> {
    const segments = await this.ensureScanned();
    const last = segments[segments.length - 1];
    if (last !== undefined && last.records < this.segmentMaxRecords() && last.bytes < this.segmentMaxBytes()) {
      return last;
    }
    const next: SegmentInfo = {
      n: last === undefined ? 1 : last.n + 1,
      path: segmentPath(this.deps.paths.auditDir, last === undefined ? 1 : last.n + 1),
      records: 0,
      bytes: 0,
      newestAt: null,
    };
    segments.push(next);
    return next;
  }

  /** Append one record (serialized through the internal mutex). */
  async append(
    type: string,
    subjectId: string | null,
    detail: Record<string, unknown>,
  ): Promise<AuditRecord> {
    // Capture the key now: a lock immediately after recording (app.lock)
    // zeroes the cache before the queued write runs.
    const captured = this.key().slice();
    const run = this.queue.then(() => this.appendInner(type, subjectId, detail, captured));
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private async appendInner(
    type: string,
    subjectId: string | null,
    detail: Record<string, unknown>,
    capturedKey: Uint8Array,
  ): Promise<AuditRecord> {
    const { fs, random, clock } = this.deps;
    const key = capturedKey;
    const segment = await this.currentSegment();
    const seq = this.lastSeq + 1;
    const record: AuditRecord = {
      seq,
      at: clock.nowIso(),
      type: sanitizeAuditType(type),
      subjectId: sanitizeSubjectId(subjectId),
      detail: sanitizeAuditDetail(detail),
      schemaVersion: 1,
    };
    const envelope = encryptEnvelope(
      encoder.encode(JSON.stringify(record)),
      key,
      KEY_IDS.audit,
      random,
      String(seq),
    );
    const frame = Buffer.alloc(4 + 4 + envelope.length);
    frame.writeUInt32LE(4 + envelope.length, 0);
    frame.writeUInt32LE(seq, 4);
    Buffer.from(envelope).copy(frame, 8);
    await fs.appendBytes(segment.path, frame);

    segment.records += 1;
    segment.bytes += frame.length;
    segment.newestAt = record.at;
    this.lastSeq = seq;

    await this.pruneRetention(key);
    return record;
  }

  private async pruneRetention(capturedKey?: Uint8Array): Promise<boolean> {
    const segments = await this.ensureScanned();
    if (segments.length <= 1) return false;
    const config = await this.deps.getConfig().catch(() => null);
    if (config === null) return false;
    const cutoffMs = this.deps.clock.now().getTime() - config.auditRetentionDays * 24 * 60 * 60 * 1000;
    let pruned = false;
    let total = segments.reduce((sum, s) => sum + s.records, 0);
    while (segments.length > 1) {
      const oldest = segments[0] as SegmentInfo;
      const tooOld = oldest.newestAt !== null && Date.parse(oldest.newestAt) < cutoffMs;
      const tooMany = total > config.auditMaxEntries;
      if (!tooOld && !tooMany) break;
      await this.deps.fs.remove(oldest.path).catch(() => undefined);
      segments.shift();
      total -= oldest.records;
      pruned = true;
    }
    if (pruned) {
      // The prune itself is audited (into the surviving newest segment).
      const seq = this.lastSeq + 1;
      const record: AuditRecord = {
        seq,
        at: this.deps.clock.nowIso(),
        type: 'audit.pruned',
        subjectId: null,
        detail: {},
        schemaVersion: 1,
      };
      const segment = segments[segments.length - 1] as SegmentInfo;
      const envelope = encryptEnvelope(
        encoder.encode(JSON.stringify(record)),
        capturedKey ?? this.key(),
        KEY_IDS.audit,
        this.deps.random,
        String(seq),
      );
      const frame = Buffer.alloc(4 + 4 + envelope.length);
      frame.writeUInt32LE(4 + envelope.length, 0);
      frame.writeUInt32LE(seq, 4);
      Buffer.from(envelope).copy(frame, 8);
      await this.deps.fs.appendBytes(segment.path, frame);
      segment.records += 1;
      segment.bytes += frame.length;
      this.lastSeq = seq;
    }
    return pruned;
  }

  /** All records across segments, ascending by seq. */
  async readAll(): Promise<AuditRecord[]> {
    const segments = await this.ensureScanned();
    const all: AuditRecord[] = [];
    for (const segment of segments) {
      all.push(...(await this.readSegmentRecords(segment.path)));
    }
    return all.sort((a, b) => a.seq - b.seq);
  }

  /** Seq gaps (deleted/corrupt frames), for Phase 30 verification. */
  async findGaps(records?: AuditRecord[]): Promise<number[]> {
    const all = records ?? (await this.readAll());
    const seqs = new Set(all.map((r) => r.seq));
    const gaps: number[] = [];
    for (let seq = 1; seq <= this.lastSeq; seq += 1) {
      if (!seqs.has(seq)) gaps.push(seq);
    }
    return gaps;
  }

  async list(query: AuditListQuery): Promise<{ entries: AuditRecord[]; total: number }> {
    this.key(); // locked guard
    const all = await this.readAll();
    const nowMs = this.deps.clock.now().getTime();
    const cutoff =
      query.range === 'today'
        ? nowMs - 24 * 60 * 60 * 1000
        : query.range === '7d'
          ? nowMs - 7 * 24 * 60 * 60 * 1000
          : query.range === '30d'
            ? nowMs - 30 * 24 * 60 * 60 * 1000
            : null;
    const filtered = all.filter((record) => {
      if (cutoff !== null && Date.parse(record.at) < cutoff) return false;
      if (query.types !== undefined && query.types.length > 0 && !query.types.includes(record.type)) {
        return false;
      }
      if (query.subjectId !== undefined && query.subjectId !== null && record.subjectId !== query.subjectId) {
        return false;
      }
      return true;
    });
    const page = Math.max(1, query.page ?? 1);
    const start = (page - 1) * PAGE_SIZE;
    const entries = filtered
      .slice()
      .sort((a, b) => b.seq - a.seq)
      .slice(start, start + PAGE_SIZE);
    return { entries, total: filtered.length };
  }
}

