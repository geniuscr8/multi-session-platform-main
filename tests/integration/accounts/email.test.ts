import { describe, expect, it } from 'vitest';
import { makeIpcHarness } from '../../helpers/ipc.js';
import { readLog } from '../../helpers/storage.js';

const tick = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

describe('login email storage (plan Phase 18)', () => {
  it('saves and clears an email through accounts:update', async () => {
    const h = makeIpcHarness();
    const added = await h.ipc.invoke('accounts:add', { label: 'Aaa', url: 'https://a.example' });
    if (!added.ok) throw new Error('setup failed');
    const updated = await h.ipc.invoke('accounts:update', {
      id: added.data.id,
      patch: { email: 'user@example.com' },
    });
    expect(updated.ok && updated.data.email).toBe('user@example.com');

    const bad = await h.ipc.invoke('accounts:update', {
      id: added.data.id,
      patch: { email: 'not-an-email' },
    });
    expect(bad).toMatchObject({ ok: false, error: { code: 'ACCOUNT_EMAIL_INVALID' } });

    const cleared = await h.ipc.invoke('accounts:update', {
      id: added.data.id,
      patch: { email: null },
    });
    expect(cleared.ok && cleared.data.email).toBeNull();
  });

  it('copies the email to the clipboard and auto-clears it', async () => {
    const h = makeIpcHarness();
    const added = await h.ipc.invoke('accounts:add', { label: 'Aaa', url: 'https://a.example' });
    if (!added.ok) throw new Error('setup failed');
    await h.ipc.invoke('accounts:update', {
      id: added.data.id,
      patch: { email: 'user@example.com' },
    });

    expect(await h.ipc.invoke('accounts:copyEmail', { id: added.data.id })).toEqual({
      ok: true,
      data: null,
    });
    expect(h.clipboard.text).toBe('user@example.com');
    expect(h.scheduledClears).toHaveLength(1);

    h.scheduledClears[0]?.();
    await tick();
    expect(h.clipboard.text).toBe('');
  });

  it('copyEmail without a saved email fails with ACCOUNT_EMAIL_INVALID', async () => {
    const h = makeIpcHarness();
    const added = await h.ipc.invoke('accounts:add', { label: 'Aaa', url: 'https://a.example' });
    if (!added.ok) throw new Error('setup failed');
    expect(await h.ipc.invoke('accounts:copyEmail', { id: added.data.id })).toMatchObject({
      ok: false,
      error: { code: 'ACCOUNT_EMAIL_INVALID' },
    });
    expect(h.clipboard.text).toBe('');
  });

  it('removing the account removes its email', async () => {
    const h = makeIpcHarness();
    const added = await h.ipc.invoke('accounts:add', { label: 'Aaa', url: 'https://a.example' });
    if (!added.ok) throw new Error('setup failed');
    await h.ipc.invoke('accounts:update', {
      id: added.data.id,
      patch: { email: 'user@example.com' },
    });
    await h.ipc.invoke('accounts:remove', { id: added.data.id });
    expect(await h.ipc.invoke('accounts:copyEmail', { id: added.data.id })).toMatchObject({
      ok: false,
      error: { code: 'ACCOUNT_NOT_FOUND' },
    });
  });

  it('never writes the email to logs or audit calls', async () => {
    const h = makeIpcHarness();
    const added = await h.ipc.invoke('accounts:add', { label: 'Aaa', url: 'https://a.example' });
    if (!added.ok) throw new Error('setup failed');
    await h.ipc.invoke('accounts:update', {
      id: added.data.id,
      patch: { email: 'user@example.com' },
    });
    await h.ipc.invoke('accounts:copyEmail', { id: added.data.id });
    expect(await readLog(h.ctx)).not.toContain('user@example.com');
    expect(JSON.stringify(h.audit.calls)).not.toContain('user@example.com');
  });
});
