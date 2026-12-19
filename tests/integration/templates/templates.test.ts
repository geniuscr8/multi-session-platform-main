import { describe, expect, it } from 'vitest';
import { createAccountsStore } from '../../../src/main/accounts/store.js';
import {
  TemplateService,
  bulkOpenAccounts,
  createTemplateStore,
} from '../../../src/main/features/templates.js';
import { WindowRegistry } from '../../../src/main/windows/registry.js';
import { rangeBetween } from '../../../src/renderer/dashboard/dashboardData.js';
import { FakeWindow } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';

const tickSleep = () => Promise.resolve();

function makeService(ctx: ReturnType<typeof makeStorageContext>) {
  const accounts = createAccountsStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
  });
  const store = createTemplateStore({
    fs: ctx.fs, clock: ctx.clock, logger: ctx.logger,
    recovery: ctx.recovery, paths: ctx.paths, random: ctx.random,
  });
  const registry = new WindowRegistry();
  const opened: string[] = [];
  const service = new TemplateService({
    store: () => store,
    getAccount: (id) => accounts.get(id),
    openAccount: (account) => {
      opened.push(account.id);
      return account.id;
    },
    registry,
    audit: { record: () => undefined },
    clock: ctx.clock,
    random: ctx.random,
    sleep: tickSleep,
  });
  return { accounts, store, registry, opened, service };
}

describe('templates and bulk open (plan Phase 22)', () => {
  it('saves and applies a template with staggering, skipping missing accounts', async () => {
    const ctx = makeStorageContext();
    const { accounts, registry, opened, service } = makeService(ctx);
    const a = await accounts.add({ label: 'Aaa', url: 'https://a.example' });
    const b = await accounts.add({ label: 'Bbb', url: 'https://b.example' });
    const ghost = await accounts.add({ label: 'Ghost', url: 'https://g.example' });
    await accounts.remove(ghost.id);

    const template = await service.save('Daily', [a.id, ghost.id, b.id], 0);
    const result = await service.apply(template.id);
    expect(result).toEqual({ opened: 2, focused: 0, skipped: 1 });
    expect(opened).toEqual([a.id, b.id]);
    expect(registry.size()).toBe(0); // stub openAccount does not register
  });

  it('rejects a second concurrent apply with TEMPLATE_APPLY_IN_PROGRESS', async () => {
    const ctx = makeStorageContext();
    const { accounts, service } = makeService(ctx);
    const a = await accounts.add({ label: 'Aaa', url: 'https://a.example' });
    const template = await service.save('Slow', [a.id], 0);

    let release: (() => void) | null = null;
    const slow = new TemplateService({
      store: () => ({ list: () => Promise.resolve([template]), get: () => Promise.resolve(template), add: () => Promise.reject(new Error('n/a')), update: () => Promise.reject(new Error('n/a')), remove: () => Promise.reject(new Error('n/a')), saveAll: () => Promise.reject(new Error('n/a')) }),
      getAccount: (id) => accounts.get(id),
      openAccount: (account) => account.id,
      registry: new WindowRegistry(),
      audit: { record: () => undefined },
      clock: ctx.clock,
      random: ctx.random,
      sleep: () => new Promise<void>((resolve) => { release = resolve; }),
    });
    const first = slow.apply(template.id);
    await expect(slow.apply(template.id)).rejects.toMatchObject({ code: 'TEMPLATE_APPLY_IN_PROGRESS' });
    (release as (() => void) | null)?.();
    await first;
    expect(service).toBeDefined();
  });

  it('bulk open rejects more than 20 before opening anything', async () => {
    const ctx = makeStorageContext();
    const { accounts, registry, opened } = makeService(ctx);
    const ids: string[] = [];
    for (let i = 0; i < 21; i += 1) {
      const a = await accounts.add({ label: `A${i}`, url: `https://${i}.example` });
      ids.push(a.id);
    }
    await expect(
      bulkOpenAccounts(ids, {
        getAccount: (id) => accounts.get(id),
        openAccount: (account) => {
          opened.push(account.id);
          return account.id;
        },
        registry,
        sleep: tickSleep,
      }),
    ).rejects.toMatchObject({ code: 'BULK_TOO_MANY' });
    expect(opened).toEqual([]);
  });

  it('bulk open focuses already-open windows', async () => {
    const ctx = makeStorageContext();
    const { accounts, registry, opened } = makeService(ctx);
    const a = await accounts.add({ label: 'Aaa', url: 'https://a.example' });
    const win = new FakeWindow({ width: 800, height: 600, title: 'A' });
    registry.set(a.id, win);
    const result = await bulkOpenAccounts([a.id], {
      getAccount: (id) => accounts.get(id),
      openAccount: (account) => {
        opened.push(account.id);
        return account.id;
      },
      registry,
      sleep: tickSleep,
    });
    expect(result).toEqual({ opened: 0, focused: 1, skipped: 0 });
    expect(win.focused).toBe(true);
    expect(opened).toEqual([]);
  });

  it('validates template sizes', async () => {
    const ctx = makeStorageContext();
    const { service } = makeService(ctx);
    await expect(service.save('Empty', [])).rejects.toMatchObject({ code: 'BULK_TOO_MANY' });
    const many = Array.from({ length: 21 }, (_, i) => `id-${i}`);
    await expect(service.save('Big', many)).rejects.toMatchObject({ code: 'BULK_TOO_MANY' });
  });
});

describe('range selection helper', () => {
  it('selects the inclusive visible range in either direction', () => {
    expect(rangeBetween(['a', 'b', 'c', 'd'], 'b', 'd')).toEqual(['b', 'c', 'd']);
    expect(rangeBetween(['a', 'b', 'c', 'd'], 'd', 'b')).toEqual(['b', 'c', 'd']);
    expect(rangeBetween(['a', 'b'], 'x', 'b')).toEqual(['b']);
  });
});
