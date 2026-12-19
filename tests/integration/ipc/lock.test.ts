import { describe, expect, it } from 'vitest';
import { makeIpcHarness } from '../../helpers/ipc.js';
import { parseKeyHeader } from '../../../src/main/security/masterKeyHeader.js';

const PASSWORD = 'correct-password-42';
const WRONG = 'wrong-password-42';

async function setup(h: ReturnType<typeof makeIpcHarness>) {
  expect(await h.ipc.invoke('lock:setup', { password: PASSWORD })).toEqual({
    ok: true,
    data: null,
  });
}

describe('lock channels (plan Phase 16)', () => {
  it('starts unconfigured and reports locked=true', async () => {
    const h = makeIpcHarness();
    const status = await h.ipc.invoke('lock:status', {});
    expect(status.ok && status.data).toMatchObject({ locked: true, configured: false });
  });

  it('setup configures but does not auto-unlock (FIRST_RUN → LOCKED)', async () => {
    const h = makeIpcHarness();
    await setup(h);
    const status = await h.ipc.invoke('lock:status', {});
    expect(status.ok && status.data).toMatchObject({ locked: true, configured: true });
    expect(h.keyCache.isUnlocked()).toBe(false);
  });

  it('rejects weak passwords and duplicate setup', async () => {
    const h = makeIpcHarness();
    expect(await h.ipc.invoke('lock:setup', { password: 'short' })).toMatchObject({
      ok: false,
      error: { code: 'LOCK_PASSWORD_WEAK' },
    });
    await setup(h);
    expect(await h.ipc.invoke('lock:setup', { password: PASSWORD })).toMatchObject({
      ok: false,
      error: { code: 'LOCK_ALREADY_CONFIGURED' },
    });
  });

  it('unlock succeeds with the right password and fills the key cache', async () => {
    const h = makeIpcHarness();
    await setup(h);
    expect(await h.ipc.invoke('lock:unlock', { password: PASSWORD })).toEqual({
      ok: true,
      data: null,
    });
    expect(h.keyCache.isUnlocked()).toBe(true);
    expect(h.lockState.isUnlocked()).toBe(true);
    const status = await h.ipc.invoke('lock:status', {});
    expect(status.ok && status.data.locked).toBe(false);
  });

  it('wrong password increments persisted counters and appends a security event', async () => {
    const h = makeIpcHarness();
    await setup(h);
    expect(await h.ipc.invoke('lock:unlock', { password: WRONG })).toMatchObject({
      ok: false,
      error: { code: 'LOCK_WRONG_PASSWORD' },
    });
    const header = parseKeyHeader(h.ctx.fs.files.get(h.ctx.paths.masterKeyHeaderFile) as string);
    expect(header.failureCount).toBe(1);
    expect(header.lastFailureAt).not.toBeNull();
    const events = JSON.parse(h.ctx.fs.files.get(h.ctx.paths.securityEventsFile) as string) as unknown[];
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain(PASSWORD);
    expect(JSON.stringify(events)).not.toContain(WRONG);
  });

  it('rate-limits after 5 failures and resumes after the delay', async () => {
    const h = makeIpcHarness();
    await setup(h);
    for (let i = 0; i < 5; i += 1) {
      await h.ipc.invoke('lock:unlock', { password: WRONG });
    }
    const blocked = await h.ipc.invoke('lock:unlock', { password: PASSWORD });
    expect(blocked).toMatchObject({ ok: false, error: { code: 'LOCK_RATE_LIMITED' } });

    h.ctx.clock.advance(6_000);
    expect(await h.ipc.invoke('lock:unlock', { password: PASSWORD })).toEqual({
      ok: true,
      data: null,
    });
    const header = parseKeyHeader(h.ctx.fs.files.get(h.ctx.paths.masterKeyHeaderFile) as string);
    expect(header.failureCount).toBe(0);
    // Security events were imported to the audit hook and cleared.
    expect(h.audit.calls.some((c) => c.type === 'app.unlockFailed')).toBe(true);
    expect(h.ctx.fs.files.get(h.ctx.paths.securityEventsFile)).toBe('[]\n');
  });

  it('lock zeroes keys', async () => {
    const h = makeIpcHarness();
    await setup(h);
    await h.ipc.invoke('lock:unlock', { password: PASSWORD });
    expect(h.keyCache.isUnlocked()).toBe(true);
    expect(await h.ipc.invoke('lock:lock', {})).toEqual({ ok: true, data: null });
    expect(h.keyCache.isUnlocked()).toBe(false);
    expect(h.lockState.isUnlocked()).toBe(false);
  });

  it('changePassword rekeys: old fails, new works, still unlocked', async () => {
    const h = makeIpcHarness();
    await setup(h);
    await h.ipc.invoke('lock:unlock', { password: PASSWORD });
    const NEW = 'brand-new-password-7';
    expect(
      await h.ipc.invoke('lock:changePassword', { oldPassword: PASSWORD, newPassword: NEW }),
    ).toEqual({ ok: true, data: null });
    expect(h.keyCache.isUnlocked()).toBe(true);
    await h.ipc.invoke('lock:lock', {});
    expect(await h.ipc.invoke('lock:unlock', { password: PASSWORD })).toMatchObject({
      ok: false,
      error: { code: 'LOCK_WRONG_PASSWORD' },
    });
    h.ctx.clock.advance(6_000);
    expect(await h.ipc.invoke('lock:unlock', { password: NEW })).toEqual({
      ok: true,
      data: null,
    });
    expect(h.audit.calls.some((c) => c.type === 'lock.passwordChanged')).toBe(true);
  });

  it('changePassword with a weak new password is rejected before rekeying', async () => {
    const h = makeIpcHarness();
    await setup(h);
    await h.ipc.invoke('lock:unlock', { password: PASSWORD });
    expect(
      await h.ipc.invoke('lock:changePassword', { oldPassword: PASSWORD, newPassword: 'weak' }),
    ).toMatchObject({ ok: false, error: { code: 'LOCK_PASSWORD_WEAK' } });
  });

  it('rejects malformed lock payloads', async () => {
    const h = makeIpcHarness();
    expect(await h.ipc.invoke('lock:unlock', { password: 123 })).toMatchObject({
      ok: false,
      error: { code: 'IPC_PAYLOAD_INVALID' },
    });
    expect(await h.ipc.invoke('lock:status', { extra: 1 })).toMatchObject({
      ok: false,
      error: { code: 'IPC_PAYLOAD_INVALID' },
    });
  });
});
