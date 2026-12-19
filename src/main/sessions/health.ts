import type { Account, Config, HealthStatus } from '../../shared/types.js';
import { resolveUserAgent } from '../features/userAgent.js';
import type { AuditHook } from '../ipc/handler.js';
import type {
  ClockPort,
  SessionPort,
  ShellPort,
  WindowFactoryPort,
} from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import { derivePartition } from './partitions.js';
import { classifyHealth } from './healthTable.js';
import { applyContentsPolicy } from '../windows/policies.js';

export interface SessionStatusInfo {
  healthStatus: HealthStatus;
  lastVerifiedAt: string | null;
}

export interface HealthServiceDeps {
  windowFactory: WindowFactoryPort;
  sessionPort: SessionPort;
  shell: ShellPort;
  logger: Logger;
  clock: ClockPort;
  audit: AuditHook;
  getConfig: () => Promise<Config>;
  updateAccount: (id: string, patch: Partial<Pick<Account, 'healthStatus' | 'lastVerifiedAt'>>) => Promise<void>;
  notifyExpired: (account: Account) => void;
  isUnlocked: () => boolean;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export class HealthService {
  private readonly statusListeners = new Set<string>();
  private readonly lastStatusByUrl = new Map<string, number>();

  constructor(private readonly deps: HealthServiceDeps) {}

  private ensureStatusListener(partition: string): void {
    if (this.statusListeners.has(partition)) return;
    this.statusListeners.add(partition);
    const session = this.deps.sessionPort.fromPartition(partition);
    session.webRequestOnCompleted(['*://*/*'], (details) => {
      if (details.resourceType === 'mainFrame') {
        this.lastStatusByUrl.set(details.url, details.statusCode);
      }
    });
  }

  /**
   * One credential-free check (plan §7.12): hidden window, no scripts,
   * single top-level GET, classification by URL/status only. Persists
   * healthStatus + lastVerifiedAt; audits and notifies on transitions.
   */
  async checkAccount(account: Account): Promise<SessionStatusInfo> {
    const previous = account.healthStatus;
    if (account.healthCheckExempt || !this.deps.isUnlocked()) {
      return { healthStatus: previous, lastVerifiedAt: account.lastVerifiedAt };
    }

    const partition = derivePartition(account.partitionKey);
    this.ensureStatusListener(partition);
    this.lastStatusByUrl.delete(account.url);

    const config = await this.deps.getConfig().catch(() => null);
    const win = this.deps.windowFactory.create({
      width: 800,
      height: 600,
      title: '',
      show: false,
      partition,
      javascript: false,
    });

    let redirects = 0;
    win.contents.on('will-redirect', () => {
      redirects += 1;
    });
    applyContentsPolicy(win.contents, 'health', {
      logger: this.deps.logger,
      shell: this.deps.shell,
      allowExternalBrowserForPopups: false,
      isDashboardUrl: () => false,
      openPopup: () => false,
    });
    win.contents.setUserAgent(
      resolveUserAgent(account, config ?? { defaultUserAgent: null }),
    );

    const timeoutMs = this.deps.timeoutMs ?? 20_000;
    const sleep = this.deps.sleep ?? defaultSleep;
    let timedOut = false;
    let loadFailed = false;
    try {
      const load = win.loadURL(account.url).catch(() => {
        loadFailed = true;
      });
      const timeout = sleep(timeoutMs).then(() => {
        timedOut = true;
      });
      await Promise.race([load, timeout]);
    } finally {
      win.close();
    }

    const finalUrl = win.getURL() || account.url;
    const captured = this.lastStatusByUrl.get(finalUrl) ?? this.lastStatusByUrl.get(account.url);
    const status = timedOut || loadFailed || redirects > 5 ? 0 : (captured ?? 200);
    const healthStatus = classifyHealth({ accountUrl: account.url, finalUrl, status });
    const lastVerifiedAt = this.deps.clock.nowIso();

    await this.deps.updateAccount(account.id, { healthStatus, lastVerifiedAt });

    if (healthStatus !== previous) {
      const reason =
        healthStatus === 'expired'
          ? 'expired'
          : healthStatus === 'healthy'
            ? 'healthy'
            : 'error';
      this.deps.audit.record('account.healthChange', account.id, { reason });
      if (healthStatus === 'expired') this.deps.notifyExpired(account);
    }
    return { healthStatus, lastVerifiedAt };
  }
}

export interface HealthSchedulerDeps {
  service: HealthService;
  listAccounts: () => Promise<Account[]>;
  getConfig: () => Promise<Pick<Config, 'healthCheckMinutes'>>;
  isUnlocked: () => boolean;
  logger: Logger;
  sleep?: (ms: number) => Promise<void>;
  randomValue?: () => number;
  tickMs?: number;
}

/**
 * Periodic scheduler (plan §7.12): per-account due times with ±10%
 * jitter, one check at a time, 5 s stagger, cancelled by lock (stop()).
 */
export class HealthScheduler {
  private timer: ReturnType<typeof setInterval> | null = null;
  private running = false;
  private stopped = false;
  private readonly nextDueById = new Map<string, number>();
  private lastRunAtMsValue: number | null = null;

  get lastRunAtMs(): number | null {
    return this.lastRunAtMsValue;
  }

  nextRunAtMs(): number | null {
    let min: number | null = null;
    for (const due of this.nextDueById.values()) {
      min = min === null ? due : Math.min(min, due);
    }
    return min;
  }

  constructor(private readonly deps: HealthSchedulerDeps) {}

  start(): void {
    if (this.timer !== null) return;
    this.stopped = false;
    void this.tick();
    this.timer = setInterval(() => {
      void this.tick();
    }, this.deps.tickMs ?? 60_000);
    (this.timer as unknown as { unref?: () => void }).unref?.();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  private intervalMsFor(baseMinutes: number): number {
    const jitter = this.deps.randomValue !== undefined ? this.deps.randomValue() : Math.random();
    const factor = 0.9 + Math.min(1, Math.max(0, jitter)) * 0.2;
    return baseMinutes * 60_000 * factor;
  }

  async tick(): Promise<void> {
    if (this.running || this.stopped) return;
    if (!this.deps.isUnlocked()) return;
    const config = await this.deps.getConfig().catch(() => null);
    if (config === null || config.healthCheckMinutes <= 0) return;

    const accounts = await this.deps.listAccounts().catch(() => [] as Account[]);
    const now = Date.now();
    const due = accounts.filter((account) => {
      if (account.healthCheckExempt) return false;
      const next = this.nextDueById.get(account.id);
      return next === undefined || now >= next;
    });
    if (due.length === 0) return;

    this.running = true;
    try {
      const sleep = this.deps.sleep ?? defaultSleep;
      for (const [index, account] of due.entries()) {
        if (this.stopped || !this.deps.isUnlocked()) break;
        if (index > 0) await sleep(5_000);
        await this.deps.service.checkAccount(account);
        this.lastRunAtMsValue = Date.now();
        this.nextDueById.set(
          account.id,
          Date.now() + this.intervalMsFor(config.healthCheckMinutes),
        );
      }
    } catch (error) {
      this.deps.logger.debug('health.schedule', 'scheduler tick failed', {
        message: error instanceof Error ? error.message : 'unknown',
      });
    } finally {
      this.running = false;
    }
  }
}
