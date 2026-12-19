import { describe, expect, it } from 'vitest';
import { createAccountsStore } from '../../../src/main/accounts/store.js';
import { makeStorageContext } from '../../helpers/storage.js';

function makeStore(ctx: ReturnType<typeof makeStorageContext>) {
  return createAccountsStore({
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    recovery: ctx.recovery,
    paths: ctx.paths,
    random: ctx.random,
  });
}

describe('accounts store (plan Phase 3)', () => {
  it('adds 20 accounts and reloads them after a restart (new store instance)', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    for (let i = 0; i < 20; i += 1) {
      await store.add({ label: `Account ${i}`, url: `https://example.com/u${i}` });
    }
    const restarted = makeStore(ctx);
    expect(await restarted.list()).toHaveLength(20);
  });

  it('returns [] on first run (missing file, no backups, no key header)', async () => {
    const ctx = makeStorageContext();
    expect(await makeStore(ctx).list()).toEqual([]);
  });

  it('rejects duplicate user-supplied IDs', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    await store.add({ id: 'mine', label: 'Mine', url: 'https://a.example' });
    await expect(
      store.add({ id: 'mine', label: 'Other', url: 'https://b.example' }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_ID_DUPLICATE' });
  });

  it('auto-suffixes generated IDs on label collision', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    const first = await store.add({ label: 'Gmail – Personal', url: 'https://mail.example' });
    const second = await store.add({ label: 'Gmail – Personal', url: 'https://mail.example' });
    expect(first.id).toBe('gmail-personal');
    expect(second.id).toBe('gmail-personal-1');
  });

  it('validates label and URL', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    await expect(store.add({ label: '', url: 'https://a.example' })).rejects.toMatchObject({
      code: 'ACCOUNT_LABEL_INVALID',
    });
    await expect(store.add({ label: 'ok', url: 'https://' })).rejects.toMatchObject({
      code: 'ACCOUNT_URL_INVALID',
    });
  });

  it('updates, removes, and normalizes sort order', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    const a = await store.add({ label: 'Aaa', url: 'https://a.example' });
    const b = await store.add({ label: 'Bbb', url: 'https://b.example' });
    ctx.clock.advance(1000);
    const updated = await store.update(a.id, { label: 'Aaa renamed', pinned: true });
    expect(updated.label).toBe('Aaa renamed');
    expect(updated.updatedAt).not.toBe(a.updatedAt);
    await store.remove(a.id);
    const remaining = await store.list();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.id).toBe(b.id);
    expect(remaining[0]?.sortOrder).toBe(0);
  });

  it('rejects reorder lists that are not a permutation', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    const a = await store.add({ label: 'Aaa', url: 'https://a.example' });
    const b = await store.add({ label: 'Bbb', url: 'https://b.example' });
    await expect(store.reorder([a.id])).rejects.toMatchObject({ code: 'IPC_PAYLOAD_INVALID' });
    await store.reorder([b.id, a.id]);
    const order = (await store.list()).map((x) => x.id);
    expect(order).toEqual([b.id, a.id]);
  });

  it('serializes concurrent saves through the store mutex', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    await Promise.all([
      store.add({ label: 'One', url: 'https://one.example' }),
      store.add({ label: 'Two', url: 'https://two.example' }),
      store.add({ label: 'Three', url: 'https://three.example' }),
    ]);
    expect(await store.list()).toHaveLength(3);
  });
});
