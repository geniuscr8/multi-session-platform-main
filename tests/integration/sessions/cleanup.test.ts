import { describe, expect, it } from 'vitest';
import { createAccountsStore } from '../../../src/main/accounts/store.js';
import { clearSession, removeAccount } from '../../../src/main/sessions/cleanup.js';
import { WindowRegistry } from '../../../src/main/windows/registry.js';
import type { AuditHook } from '../../../src/main/ipc/handler.js';
import { FakeFileSystem, FakeSession, FakeWindowFactory } from '../../helpers/fakes.js';
import { makeStorageContext } from '../../helpers/storage.js';

class RecordingAudit implements AuditHook {
  readonly calls: Array<{ type: string; subjectId: string | null }> = [];
  record(type: string, subjectId: string | null): void {
    this.calls.push({ type, subjectId });
  }
}

async function setup() {
  const ctx = makeStorageContext();
  const accounts = createAccountsStore({
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    recovery: ctx.recovery,
    paths: ctx.paths,
    random: ctx.random,
  });
  const account = await accounts.add({ label: 'Aaa', url: 'https://a.example' });
  const registry = new WindowRegistry();
  const windowFactory = new FakeWindowFactory();
  const sessionPort = new FakeSession();
  const audit = new RecordingAudit();
  const deps = {
    registry,
    sessionPort,
    fs: ctx.fs,
    logger: ctx.logger,
    audit,
    paths: ctx.paths,
    sleep: () => Promise.resolve(),
  };
  const partitionDir = `${ctx.paths.partitionsDir}/${account.partitionKey}`;
  return { ctx, accounts, account, registry, windowFactory, sessionPort, audit, deps, partitionDir };
}

describe('session cleanup (plan Phase 7)', () => {
  it('clears storage, cache, and auth state without deleting the partition folder', async () => {
    const { ctx, account, registry, windowFactory, sessionPort, audit, deps, partitionDir } =
      await setup();
    await ctx.fs.writeText(`${partitionDir}/Cookies`, 'opaque');
    const win = windowFactory.create({ width: 800, height: 600, title: 't' });
    registry.set(account.id, win);

    await clearSession(account, deps);

    expect(win.closed).toBe(true);
    const session = sessionPort.byPartition.get(`persist:${account.partitionKey}`);
    expect(session?.storageCleared).toBe(1);
    expect(session?.cacheCleared).toBe(1);
    expect(session?.authCleared).toBe(1);
    expect(await ctx.fs.exists(`${partitionDir}/Cookies`)).toBe(true);
    expect(audit.calls).toContainEqual({ type: 'account.sessionClear', subjectId: account.id });
  });

  it('removes the account but keeps the partition by default', async () => {
    const { ctx, accounts, account, audit, deps, partitionDir } = await setup();
    await ctx.fs.writeText(`${partitionDir}/Cookies`, 'opaque');
    await removeAccount(account, false, { ...deps, removeFromStore: (id) => accounts.remove(id) });
    expect(await accounts.list()).toHaveLength(0);
    expect(await ctx.fs.exists(`${partitionDir}/Cookies`)).toBe(true);
    expect(audit.calls).toContainEqual({ type: 'account.remove', subjectId: account.id });
  });

  it('deletes the partition folder when requested', async () => {
    const { ctx, accounts, account, deps, partitionDir } = await setup();
    await ctx.fs.writeText(`${partitionDir}/Cookies`, 'opaque');
    await removeAccount(account, true, { ...deps, removeFromStore: (id) => accounts.remove(id) });
    expect(await accounts.list()).toHaveLength(0);
    expect(await ctx.fs.exists(partitionDir)).toBe(false);
  });

  it('closes an open window before deleting its partition', async () => {
    const { ctx, accounts, account, registry, windowFactory, deps, partitionDir } = await setup();
    await ctx.fs.writeText(`${partitionDir}/Cookies`, 'x');
    const win = windowFactory.create({ width: 800, height: 600, title: 't' });
    registry.set(account.id, win);
    await removeAccount(account, true, { ...deps, removeFromStore: (id) => accounts.remove(id) });
    expect(win.closed).toBe(true);
    expect(await ctx.fs.exists(partitionDir)).toBe(false);
  });

  it('retries once then warns when the folder delete fails, without rolling back the store', async () => {
    const { ctx, accounts, account, deps, partitionDir } = await setup();
    await ctx.fs.writeText(`${partitionDir}/Cookies`, 'x');
    let attempts = 0;
    class LockedFileSystem extends FakeFileSystem {
      override removeRecursive(): Promise<void> {
        attempts += 1;
        return Promise.reject(new Error('locked by indexer'));
      }
    }
    await removeAccount(account, true, {
      ...deps,
      fs: new LockedFileSystem(),
      removeFromStore: (id) => accounts.remove(id),
    });
    expect(attempts).toBe(2);
    expect(await accounts.list()).toHaveLength(0);
    expect(await ctx.fs.exists(`${partitionDir}/Cookies`)).toBe(true); // orphan remains
  });
});
