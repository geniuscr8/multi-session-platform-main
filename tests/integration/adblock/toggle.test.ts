import { describe, expect, it } from 'vitest';
import { AdblockService, type AdblockEngineLike } from '../../../src/main/features/adblock.js';
import type { Account } from '../../../src/shared/types.js';
import { makeStorageContext } from '../../helpers/storage.js';

function account(adblockEnabled: boolean): Account {
  return {
    id: 'a',
    partitionKey: 'c'.repeat(32),
    label: 'A',
    url: 'https://a.example',
    group: null,
    tags: [],
    notes: null,
    pinned: false,
    sortOrder: 0,
    userAgent: null,
    adblockEnabled,
    healthCheckExempt: false,
    email: null,
    windowState: null,
    healthStatus: 'unknown',
    lastVerifiedAt: null,
    lastOpenedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    schemaVersion: 1,
  };
}

function make(options: { global?: boolean; fetchText?: (url: string) => Promise<string> } = {}) {
  const ctx = makeStorageContext();
  ctx.fs.clockNow = ctx.clock.now().getTime();
  const enabledSessions: unknown[] = [];
  let engineCreations = 0;
  const service = new AdblockService({
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    getConfig: () => Promise.resolve({ adblockGlobalEnabled: options.global ?? true }),
    getSession: (partition) => ({ partition }),
    createEngine: (lists) => {
      engineCreations += 1;
      const engine: AdblockEngineLike = {
        enableInSession: (session) => {
          enabledSessions.push(session);
        },
      };
      void lists;
      return Promise.resolve(engine);
    },
    fetchText: options.fetchText ?? (() => Promise.resolve('||ads.example^\n')),
  });
  return { ctx, service, enabledSessions, creations: () => engineCreations };
}

describe('adblock service (plan Phase 23)', () => {
  it('does nothing while the global toggle is off', async () => {
    const { service, enabledSessions, creations } = make({ global: false });
    expect(await service.applyToAccount(account(true))).toBe(false);
    expect(enabledSessions).toEqual([]);
    expect(creations()).toBe(0);
  });

  it('does nothing for accounts that did not opt in', async () => {
    const { service, enabledSessions } = make();
    expect(await service.applyToAccount(account(false))).toBe(false);
    expect(enabledSessions).toEqual([]);
  });

  it('enables blocking on the account partition and caches lists', async () => {
    const { ctx, service, enabledSessions, creations } = make();
    expect(await service.applyToAccount(account(true))).toBe(true);
    expect(enabledSessions).toEqual([{ partition: `persist:${'c'.repeat(32)}` }]);
    expect(ctx.fs.files.get(`${ctx.paths.adblockDir}/easylist.txt`)).toContain('||ads.example^');

    // Second account reuses the engine without re-downloading.
    expect(await service.applyToAccount(account(true))).toBe(true);
    expect(creations()).toBe(1);
    expect((await service.getStatus()).listsCached).toBe(true);
  });

  it('falls back to cached lists when refreshing fails', async () => {
    const first = make();
    await first.service.applyToAccount(account(true));

    const offline = make({
      fetchText: () => Promise.reject(new Error('offline')),
    });
    // Share the same fake filesystem cache.
    offline.ctx.fs = first.ctx.fs;
    const service2 = new AdblockService({
      fs: first.ctx.fs,
      clock: first.ctx.clock,
      logger: first.ctx.logger,
      paths: first.ctx.paths,
      getConfig: () => Promise.resolve({ adblockGlobalEnabled: true }),
      getSession: (partition) => ({ partition }),
      createEngine: (lists) =>
        Promise.resolve({
          enableInSession: () => undefined,
          lists,
        } as AdblockEngineLike),
      fetchText: () => Promise.reject(new Error('offline')),
    });
    void offline;
    expect(await service2.applyToAccount(account(true))).toBe(true);
  });

  it('returns false without lists and without throwing', async () => {
    const { service } = make({ fetchText: () => Promise.reject(new Error('offline')) });
    expect(await service.applyToAccount(account(true))).toBe(false);
  });
});
