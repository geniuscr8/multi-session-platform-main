import { describe, expect, it } from 'vitest';
import { makeIpcHarness } from '../../helpers/ipc.js';

describe('accounts IPC channels (plan Phase 4)', () => {
  it('lists [] on a fresh install', async () => {
    const { ipc } = makeIpcHarness();
    expect(await ipc.invoke('accounts:list', {})).toEqual({ ok: true, data: [] });
  });

  it('adds an account with a generated ID and normalized URL', async () => {
    const { ipc } = makeIpcHarness();
    const result = await ipc.invoke('accounts:add', { label: 'Gmail', url: 'mail.google.com' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.id).toBe('gmail');
      expect(result.data.url).toBe('https://mail.google.com');
      expect(result.data.partitionKey).toMatch(/^[0-9a-f]{32}$/);
    }
  });

  it('rejects a duplicate explicit ID', async () => {
    const { ipc } = makeIpcHarness();
    await ipc.invoke('accounts:add', { id: 'mine', label: 'Mine', url: 'https://a.example' });
    const second = await ipc.invoke('accounts:add', {
      id: 'mine',
      label: 'Other',
      url: 'https://b.example',
    });
    expect(second).toMatchObject({ ok: false, error: { code: 'ACCOUNT_ID_DUPLICATE' } });
  });

  it('returns a validation code instead of throwing', async () => {
    const { ipc } = makeIpcHarness();
    const result = await ipc.invoke('accounts:add', { label: '', url: 'x' });
    expect(result).toMatchObject({ ok: false, error: { code: 'ACCOUNT_LABEL_INVALID' } });
  });

  it('rejects unknown fields in the payload', async () => {
    const { ipc } = makeIpcHarness();
    const result = await ipc.invoke('accounts:add', {
      label: 'A',
      url: 'https://a.example',
      evil: true,
    });
    expect(result).toMatchObject({ ok: false, error: { code: 'IPC_PAYLOAD_INVALID' } });
  });

  it('updates with a validated patch and rejects unknown patch keys', async () => {
    const { ipc } = makeIpcHarness();
    const added = await ipc.invoke('accounts:add', { label: 'Aaa', url: 'https://a.example' });
    if (!added.ok) throw new Error('setup failed');
    const updated = await ipc.invoke('accounts:update', {
      id: added.data.id,
      patch: { label: 'Renamed', pinned: true },
    });
    expect(updated.ok && updated.data.label).toBe('Renamed');
    const bad = await ipc.invoke('accounts:update', {
      id: added.data.id,
      patch: { id: 'hijack' } as never,
    });
    expect(bad).toMatchObject({ ok: false, error: { code: 'IPC_PAYLOAD_INVALID' } });
  });

  it('removes accounts and records audit hooks with no label or URL', async () => {
    const { ipc, audit } = makeIpcHarness();
    const added = await ipc.invoke('accounts:add', { label: 'Aaa', url: 'https://a.example' });
    if (!added.ok) throw new Error('setup failed');
    const removed = await ipc.invoke('accounts:remove', { id: added.data.id });
    expect(removed).toEqual({ ok: true, data: null });
    const types = audit.calls.map((c) => c.type);
    expect(types).toContain('account.add');
    expect(types).toContain('account.remove');
    for (const call of audit.calls) {
      expect(call.subjectId).toBe(added.data.id);
      expect(JSON.stringify(call)).not.toContain('Aaa');
      expect(JSON.stringify(call)).not.toContain('a.example');
    }
  });

  it('reorders accounts', async () => {
    const { ipc } = makeIpcHarness();
    const a = await ipc.invoke('accounts:add', { label: 'Aaa', url: 'https://a.example' });
    const b = await ipc.invoke('accounts:add', { label: 'Bbb', url: 'https://b.example' });
    if (!a.ok || !b.ok) throw new Error('setup failed');
    await ipc.invoke('accounts:reorder', { ids: [b.data.id, a.data.id] });
    const list = await ipc.invoke('accounts:list', {});
    if (!list.ok) throw new Error('list failed');
    expect(list.data.map((x) => x.id)).toEqual([b.data.id, a.data.id]);
  });

  it('serves group channels (seeded defaults)', async () => {
    const { ipc } = makeIpcHarness();
    const list = await ipc.invoke('groups:list', {});
    if (!list.ok) throw new Error('groups failed');
    expect(list.data.map((g) => g.id)).toEqual(['work', 'personal', 'social', 'finance']);
  });
});
