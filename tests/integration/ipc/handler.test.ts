import { describe, expect, it } from 'vitest';
import { CHANNELS, type ChannelId } from '../../../src/shared/ipc-contract.js';
import { validators } from '../../../src/main/ipc/validators.js';
import { makeIpcHarness } from '../../helpers/ipc.js';

const ALL_HANDLER_CHANNELS: string[] = Object.values(CHANNELS)
  .flatMap((ns) => Object.values(ns))
  .filter((channel) => channel !== CHANNELS.notifications.event);

describe('IPC handler pipeline (plan Phase 4)', () => {
  it('registers a handler for every contract channel', () => {
    const { ipc } = makeIpcHarness();
    expect(ipc.handlers.size).toBe(ALL_HANDLER_CHANNELS.length);
    for (const channel of ALL_HANDLER_CHANNELS) {
      expect(ipc.handlers.has(channel), channel).toBe(true);
    }
  });

  it('has a validator for every contract channel', () => {
    for (const channel of ALL_HANDLER_CHANNELS) {
      expect(typeof validators[channel as ChannelId], channel).toBe('function');
    }
  });

  it('returns live status for update:status (all channels implemented)', async () => {
    const { ipc } = makeIpcHarness();
    const result = await ipc.invoke('update:status', {});
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.state).toBe('idle');
    }
  });

  it('rejects extra payload keys', async () => {
    const { ipc } = makeIpcHarness();
    const result = await ipc.invoke('accounts:list', { extra: true });
    expect(result).toMatchObject({ ok: false, error: { code: 'IPC_PAYLOAD_INVALID' } });
  });

  it('rejects a null payload', async () => {
    const { ipc } = makeIpcHarness();
    const result = await ipc.invoke('accounts:list', null);
    expect(result).toMatchObject({ ok: false, error: { code: 'IPC_PAYLOAD_INVALID' } });
  });

  it('maps handler errors without throwing, then keeps serving', async () => {
    const { ipc } = makeIpcHarness();
    const missing = await ipc.invoke('accounts:get', { id: 'nope' });
    expect(missing).toMatchObject({ ok: false, error: { code: 'ACCOUNT_NOT_FOUND' } });
    // "Main keeps running": the next call succeeds.
    const listed = await ipc.invoke('accounts:list', {});
    expect(listed).toEqual({ ok: true, data: [] });
  });

  it('normalizes a null result to data: null', async () => {
    const { ipc } = makeIpcHarness();
    const result = await ipc.invoke('accounts:reorder', { ids: [] });
    expect(result).toEqual({ ok: true, data: null });
  });

  it('never leaks internal error messages', async () => {
    const { ipc } = makeIpcHarness();
    const missing = await ipc.invoke('accounts:get', { id: 'nope' });
    if (!missing.ok) {
      expect(missing.error.message).toBe('Account not found.');
    }
  });
});
