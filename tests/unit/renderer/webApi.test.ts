import { describe, expect, it } from 'vitest';
import { createWebApi, type KeyValueStorage } from '../../../src/renderer/web/api.js';

class FakeStorage implements KeyValueStorage {
  readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

describe('web Api adapter (web companion target)', () => {
  it('seeds groups on first use', async () => {
    const api = createWebApi(new FakeStorage());
    const groups = await api.groups.list();
    expect(groups.ok && groups.data.map((g) => g.id)).toEqual([
      'work',
      'personal',
      'social',
      'finance',
    ]);
  });

  it('adds, lists, and persists accounts across adapter instances', async () => {
    const storage = new FakeStorage();
    const first = createWebApi(storage);
    const added = await first.accounts.add({ label: 'Gmail', url: 'mail.google.com' });
    expect(added.ok && added.data.url).toBe('https://mail.google.com');
    expect(added.ok && added.data.id).toBe('gmail');

    const second = createWebApi(storage);
    const list = await second.accounts.list();
    expect(list.ok && list.data).toHaveLength(1);
  });

  it('rejects duplicate IDs and invalid input', async () => {
    const api = createWebApi(new FakeStorage());
    await api.accounts.add({ id: 'mine', label: 'Mine', url: 'https://a.example' });
    expect(await api.accounts.add({ id: 'mine', label: 'Other', url: 'https://b.example' })).toMatchObject({
      ok: false,
      error: { code: 'ACCOUNT_ID_DUPLICATE' },
    });
    expect(await api.accounts.add({ label: '', url: 'https://a.example' })).toMatchObject({
      ok: false,
      error: { code: 'ACCOUNT_LABEL_INVALID' },
    });
  });

  it('reports FEATURE_NOT_READY for Electron-only operations', async () => {
    const api = createWebApi(new FakeStorage());
    expect(await api.accounts.open('anything')).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_NOT_READY' },
    });
    expect(await api.lock.unlock('whatever-123')).toMatchObject({
      ok: false,
      error: { code: 'FEATURE_NOT_READY' },
    });
    const status = await api.lock.status();
    expect(status.ok && status.data).toMatchObject({ locked: false, configured: false });
  });

  it('validates settings writes', async () => {
    const api = createWebApi(new FakeStorage());
    expect(await api.settings.set({ autoLockMinutes: 999 })).toMatchObject({
      ok: false,
      error: { code: 'CONFIG_VALUE_INVALID' },
    });
    const applied = await api.settings.set({ theme: 'light' });
    expect(applied.ok && applied.data.theme).toBe('light');
  });
});
