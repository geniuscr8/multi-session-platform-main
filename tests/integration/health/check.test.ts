import { describe, expect, it } from 'vitest';
import { HealthScheduler, HealthService } from '../../../src/main/sessions/health.js';
import type { Account } from '../../../src/shared/types.js';
import { defaultConfig } from '../../../src/shared/types.js';
import { FakeClock, FakeFileSystem, FakeSession, FakeWindow, FakeWindowFactory } from '../../helpers/fakes.js';
import { createLogger } from '../../../src/main/system/logger.js';

function account(overrides: Partial<Account> = {}): Account {
  return {
    id: 'acc-1',
    partitionKey: 'b'.repeat(32),
    label: 'Mail',
    url: 'https://mail.example/inbox',
    group: null,
    tags: [],
    notes: null,
    pinned: false,
    sortOrder: 0,
    userAgent: null,
    adblockEnabled: false,
    healthCheckExempt: false,
    email: null,
    windowState: null,
    healthStatus: 'unknown',
    lastVerifiedAt: null,
    lastOpenedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    schemaVersion: 1,
    ...overrides,
  };
}

class ScenarioWindow extends FakeWindow {
  scenario: { finalUrl: string; status: number } = { finalUrl: 'https://mail.example/inbox', status: 200 };
  sessionStore: { emitCompleted(url: string, status: number): void } | null = null;
  override loadURL(url: string): Promise<void> {
    this.loadedUrl = url;
    this.finalUrl = this.scenario.finalUrl;
    this.sessionStore?.emitCompleted(this.scenario.finalUrl, this.scenario.status);
    return Promise.resolve();
  }
}

class ScenarioFactory extends FakeWindowFactory {
  scenario = { finalUrl: 'https://mail.example/inbox', status: 200 };
  window: ScenarioWindow | null = null;
  override create(options: ConstructorParameters<typeof FakeWindow>[0]): ScenarioWindow {
    const win = new ScenarioWindow(options);
    win.scenario = this.scenario;
    this.window = win;
    this.created.push(win);
    return win;
  }
}

function makeService(scenario: { finalUrl: string; status: number }, unlocked = true) {
  const fs = new FakeFileSystem();
  const clock = new FakeClock();
  const logger = createLogger({ fs, clock, logsDir: '/l', userDataDir: '/d', homeDir: '/h', includeDebug: true });
  const factory = new ScenarioFactory();
  factory.scenario = scenario;
  const sessionPort = new FakeSession();
  const updates: Array<{ id: string; healthStatus: string }> = [];
  const expiredNotified: string[] = [];
  const auditCalls: Array<{ type: string; reason?: unknown }> = [];
  const service = new HealthService({
    windowFactory: factory,
    sessionPort,
    shell: { openExternal: () => Promise.resolve(), openPath: () => Promise.resolve() },
    logger,
    clock,
    audit: {
      record: (type, _subject, detail) => {
        auditCalls.push({ type, reason: detail['reason'] });
      },
    },
    getConfig: () => Promise.resolve(defaultConfig()),
    updateAccount: (id, patch) => {
      updates.push({ id, healthStatus: patch.healthStatus ?? '?' });
      return Promise.resolve();
    },
    notifyExpired: (acct) => {
      expiredNotified.push(acct.id);
    },
    isUnlocked: () => unlocked,
    sleep: () => new Promise(() => undefined), // never times out
  });
  return { factory, sessionPort, service, updates, expiredNotified, auditCalls };
}

function wireCompleted(factory: ScenarioFactory, sessionPort: FakeSession, account: Account): void {
  const store = sessionPort.fromPartition(`persist:${account.partitionKey}`) as unknown as {
    emitCompleted(url: string, status: number): void;
  };
  const originalCreate = factory.create.bind(factory);
  factory.create = (options) => {
    const win = originalCreate(options);
    win.sessionStore = store;
    return win;
  };
}

describe('health service (plan §7.12)', () => {
  it('healthy account: persists status and destroys the hidden window', async () => {
    const acct = account();
    const { factory, sessionPort, service, updates } = makeService({
      finalUrl: 'https://mail.example/inbox',
      status: 200,
    });
    wireCompleted(factory, sessionPort, acct);
    const result = await service.checkAccount(acct);
    expect(result.healthStatus).toBe('healthy');
    expect(result.lastVerifiedAt).not.toBeNull();
    expect(updates).toEqual([{ id: 'acc-1', healthStatus: 'healthy' }]);
    expect(factory.window?.closed).toBe(true);
    expect(factory.window?.options.javascript).toBe(false);
    expect(factory.window?.options.show).toBe(false);
  });

  it('expired transition audits and notifies exactly once', async () => {
    const acct = account({ healthStatus: 'healthy' });
    const { factory, sessionPort, service, expiredNotified, auditCalls } = makeService({
      finalUrl: 'https://mail.example/login?next=/inbox',
      status: 302,
    });
    wireCompleted(factory, sessionPort, acct);
    const result = await service.checkAccount(acct);
    expect(result.healthStatus).toBe('expired');
    expect(expiredNotified).toEqual(['acc-1']);
    expect(auditCalls).toEqual([{ type: 'account.healthChange', reason: 'expired' }]);
  });

  it('error on 5xx without notification', async () => {
    const acct = account({ healthStatus: 'healthy' });
    const { factory, sessionPort, service, expiredNotified } = makeService({
      finalUrl: 'https://mail.example/inbox',
      status: 503,
    });
    wireCompleted(factory, sessionPort, acct);
    expect((await service.checkAccount(acct)).healthStatus).toBe('error');
    expect(expiredNotified).toEqual([]);
  });

  it('skips exempt accounts and locked state without opening windows', async () => {
    const exempt = account({ healthCheckExempt: true, healthStatus: 'healthy' });
    const a = makeService({ finalUrl: 'https://mail.example/inbox', status: 200 });
    wireCompleted(a.factory, a.sessionPort, exempt);
    expect((await a.service.checkAccount(exempt)).healthStatus).toBe('healthy');
    expect(a.factory.created).toHaveLength(0);

    const locked = makeService({ finalUrl: 'https://mail.example/inbox', status: 200 }, false);
    wireCompleted(locked.factory, locked.sessionPort, account());
    await locked.service.checkAccount(account());
    expect(locked.factory.created).toHaveLength(0);
  });
});

describe('health scheduler', () => {
  it('checks due non-exempt accounts once per interval window', async () => {
    const checked: string[] = [];
    const service = {
      checkAccount: (acct: Account) => {
        checked.push(acct.id);
        return Promise.resolve({ healthStatus: 'healthy' as const, lastVerifiedAt: null });
      },
    } as unknown as HealthService;
    const fs = new FakeFileSystem();
    const logger = createLogger({ fs, clock: new FakeClock(), logsDir: '/l', userDataDir: '/d', homeDir: '/h', includeDebug: true });
    const scheduler = new HealthScheduler({
      service,
      listAccounts: () =>
        Promise.resolve([
          account({ id: 'a' }),
          account({ id: 'b', healthCheckExempt: true }),
          account({ id: 'c' }),
        ]),
      getConfig: () => Promise.resolve({ healthCheckMinutes: 240 }),
      isUnlocked: () => true,
      logger,
      sleep: () => Promise.resolve(),
      randomValue: () => 0.5,
    });
    await scheduler.tick();
    expect(checked).toEqual(['a', 'c']);
    await scheduler.tick();
    expect(checked).toEqual(['a', 'c']);
  });
});
