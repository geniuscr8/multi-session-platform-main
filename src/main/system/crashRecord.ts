import type { WorkspaceSlot } from '../../shared/types.js';
import type { ClockPort, FileSystemPort, RandomSource } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import type { WindowRegistry } from '../windows/registry.js';
import { KEY_IDS, decryptEnvelope, encryptEnvelope } from '../security/encryption.js';

/**
 * Crash detection + last-session record (plan Phase 26): a `.lock` file
 * (PID + start time) marks a live run; `last-session.enc` holds the open
 * windows with geometry, updated on open/close while unlocked. Closes
 * caused by lock are excluded via suspend(), so a lock-then-kill still
 * recovers the pre-lock set.
 */
export interface CrashRecordDeps {
  fs: FileSystemPort;
  random: RandomSource;
  clock: ClockPort;
  logger: Logger;
  paths: AppPaths;
  registry: WindowRegistry;
  getKey: () => Uint8Array;
  pid?: number;
}

interface LastSessionFile {
  schemaVersion: 1;
  updatedAt: string;
  sessions: WorkspaceSlot[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class CrashRecordService {
  private suspended = false;
  private crashedLastRun = false;

  /** Clear the in-memory crash flag after it has been audited once. */
  consumeCrashFlag(): boolean {
    const was = this.crashedLastRun;
    this.crashedLastRun = false;
    return was;
  }
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: CrashRecordDeps) {}

  get wasCrashed(): boolean {
    return this.crashedLastRun;
  }

  /** At startup: detect an unclean previous exit, then write our lock. */
  async checkOnStartup(): Promise<boolean> {
    const { fs, paths, clock, logger } = this.deps;
    this.crashedLastRun = await fs.exists(paths.lockFile);
    if (this.crashedLastRun) {
      logger.warn('crash.detect', 'previous run did not exit cleanly');
    }
    await fs.mkdir(paths.dataDir);
    await fs.writeText(
      paths.lockFile,
      `${JSON.stringify({ pid: this.deps.pid ?? 0, startedAt: clock.nowIso() })}\n`,
    );
    return this.crashedLastRun;
  }

  /** Clean exit: remove the lock so the next start is not a "crash". */
  async clearOnQuit(): Promise<void> {
    await this.deps.fs.remove(this.deps.paths.lockFile).catch(() => undefined);
  }

  /** Suppress recording (during lock-initiated closes). */
  suspend(): void {
    this.suspended = true;
  }

  resume(): void {
    this.suspended = false;
  }

  private snapshot(): WorkspaceSlot[] {
    const { registry } = this.deps;
    const slots: WorkspaceSlot[] = [];
    for (const accountId of registry.list()) {
      const win = registry.get(accountId);
      if (win === undefined || win.isDestroyed()) continue;
      const bounds = win.getBounds();
      slots.push({
        accountId,
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        maximized: win.isMaximized(),
      });
    }
    return slots;
  }

  /** Persist the current open set (debounced by the caller via queue). */
  recordNow(): void {
    if (this.suspended) return;
    const sessions = this.snapshot();
    const run = this.queue.then(() => this.writeSessions(sessions));
    this.queue = run.then(
      () => undefined,
      () => undefined,
    );
  }

  private async writeSessions(sessions: WorkspaceSlot[]): Promise<void> {
    const { fs, random, clock, paths, logger } = this.deps;
    try {
      const key = this.deps.getKey();
      const file: LastSessionFile = {
        schemaVersion: 1,
        updatedAt: clock.nowIso(),
        sessions,
      };
      const envelope = encryptEnvelope(
        encoder.encode(JSON.stringify(file)),
        key,
        KEY_IDS.lastSession,
        random,
      );
      await fs.mkdir(paths.dataDir);
      await fs.writeBytes(paths.lastSessionEncFile, envelope);
    } catch (error) {
      logger.debug('crash.record', 'could not persist last session', {
        message: error instanceof Error ? error.message : 'unknown',
      });
    }
  }

  async loadLastSession(): Promise<WorkspaceSlot[]> {
    const { fs, paths, logger } = this.deps;
    if (!(await fs.exists(paths.lastSessionEncFile))) return [];
    try {
      const key = this.deps.getKey();
      const plaintext = decryptEnvelope(
        await fs.readBytes(paths.lastSessionEncFile),
        key,
        KEY_IDS.lastSession,
      );
      const parsed = JSON.parse(decoder.decode(plaintext)) as LastSessionFile;
      if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.sessions)) return [];
      return parsed.sessions.filter((s) => typeof s?.accountId === 'string');
    } catch {
      logger.warn('crash.record', 'last-session.enc unreadable; treating as empty');
      return [];
    }
  }

  async clearLastSession(): Promise<void> {
    await this.deps.fs.remove(this.deps.paths.lastSessionEncFile).catch(() => undefined);
  }
}

