import { describe, expect, it } from 'vitest';
import { runMigrations, type Migration } from '../../../src/main/migrations/index.js';
import { FakeClock, FakeFileSystem } from '../../helpers/fakes.js';

interface Doc {
  v: number;
  name: string;
}

const m1to2: Migration<Doc> = {
  from: 1,
  to: 2,
  description: 'add name suffix',
  up: (doc) => ({ ...doc, v: 2, name: `${doc.name}-2` }),
  down: (doc) => ({ ...doc, v: 1, name: doc.name.replace(/-2$/, '') }),
};

const m2to3: Migration<Doc> = {
  from: 2,
  to: 3,
  description: 'rename back',
  up: (doc) => ({ ...doc, v: 3 }),
  down: (doc) => ({ ...doc, v: 2 }),
};

function makeDeps() {
  const fs = new FakeFileSystem();
  const clock = new FakeClock();
  return { fs, clock, deps: { fs, clock, path: '/data/store.json' } };
}

describe('runMigrations (plan §4.2/§7.0.3)', () => {
  it('no-op when from equals to', async () => {
    const { deps } = makeDeps();
    const result = await runMigrations('s', { v: 1, name: 'a' }, 1, 1, [], deps);
    expect(result.value).toEqual({ v: 1, name: 'a' });
    expect(result.applied).toEqual([]);
  });

  it('rejects a newer stored version with STORE_VERSION_UNSUPPORTED', async () => {
    const { deps } = makeDeps();
    await expect(
      runMigrations('s', { v: 3, name: 'a' }, 3, 1, [m1to2], deps),
    ).rejects.toMatchObject({ code: 'STORE_VERSION_UNSUPPORTED' });
  });

  it('fails when a step in the chain is missing', async () => {
    const { deps } = makeDeps();
    await expect(
      runMigrations('s', { v: 1, name: 'a' }, 1, 3, [m1to2], deps),
    ).rejects.toMatchObject({ code: 'STORE_MIGRATION_FAILED' });
  });

  it('runs the chain and writes a .bak.<ts> copy first', async () => {
    const { fs, deps } = makeDeps();
    await fs.writeText('/data/store.json', JSON.stringify({ v: 1, name: 'a' }));
    const result = await runMigrations('s', { v: 1, name: 'a' }, 1, 3, [m1to2, m2to3], deps);
    expect(result.value).toEqual({ v: 3, name: 'a-2' });
    expect(result.applied).toHaveLength(2);
    const bak = [...fs.files.keys()].find((k) => k.includes('.bak.'));
    expect(bak).toBeDefined();
    expect(fs.files.get(bak as string)).toBe(JSON.stringify({ v: 1, name: 'a' }));
  });

  it('attempts down() when up() fails and reports STORE_MIGRATION_FAILED', async () => {
    const { deps } = makeDeps();
    let downCalls = 0;
    const failing: Migration<Doc> = {
      from: 1,
      to: 2,
      description: 'boom',
      up: (doc) => ({ ...doc, v: 2 }),
      down: (doc) => {
        downCalls += 1;
        return { ...doc, v: 1 };
      },
    };
    const thrower: Migration<Doc> = {
      from: 2,
      to: 3,
      description: 'throws',
      up: () => {
        throw new Error('boom');
      },
      down: (doc) => doc,
    };
    await expect(
      runMigrations('s', { v: 1, name: 'a' }, 1, 3, [failing, thrower], deps),
    ).rejects.toMatchObject({ code: 'STORE_MIGRATION_FAILED' });
    expect(downCalls).toBe(1);
  });
});
