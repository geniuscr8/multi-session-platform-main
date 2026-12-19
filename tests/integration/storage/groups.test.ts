import { describe, expect, it } from 'vitest';
import { createGroupStore } from '../../../src/main/accounts/groupStore.js';
import { makeStorageContext } from '../../helpers/storage.js';

function makeStore(ctx: ReturnType<typeof makeStorageContext>) {
  return createGroupStore({
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    recovery: ctx.recovery,
    paths: ctx.paths,
  });
}

describe('group store (plan §7.3)', () => {
  it('seeds work/personal/social/finance on first load and persists them', async () => {
    const ctx = makeStorageContext();
    const groups = await makeStore(ctx).list();
    expect(groups.map((g) => g.id)).toEqual(['work', 'personal', 'social', 'finance']);
    expect(ctx.fs.files.has(ctx.paths.groupsFile)).toBe(true);
    // second instance reads the persisted seed, does not duplicate
    expect(await makeStore(ctx).list()).toHaveLength(4);
  });

  it('adds, updates, and removes groups', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    const added = await store.add({ id: 'hobby', label: 'Hobby', color: '#123456' });
    expect(added.sortOrder).toBe(4);
    const renamed = await store.update('hobby', { label: 'Hobbies' });
    expect(renamed.label).toBe('Hobbies');
    await store.remove('hobby');
    expect((await store.list()).some((g) => g.id === 'hobby')).toBe(false);
  });

  it('rejects duplicate and invalid group IDs', async () => {
    const ctx = makeStorageContext();
    const store = makeStore(ctx);
    await expect(store.add({ id: 'work', label: 'Work 2', color: '#000000' })).rejects.toMatchObject(
      { code: 'GROUP_ID_INVALID' },
    );
    await expect(
      store.add({ id: '-bad', label: 'Bad', color: '#000000' }),
    ).rejects.toMatchObject({ code: 'GROUP_ID_INVALID' });
  });
});
