import { describe, expect, it } from 'vitest';
import {
  checkPasswordPolicy,
  normalizePassword,
} from '../../../src/main/security/masterPassword.js';
import {
  backoffMs,
  canAttempt,
  sanitizePersistedTimestamp,
} from '../../../src/main/security/rateLimit.js';

describe('master password policy (plan §7.5)', () => {
  it('accepts 12+ chars with a letter and a digit', () => {
    expect(checkPasswordPolicy('correct horse 42')).toEqual({ ok: true });
  });
  it('rejects short, all-letter, and all-digit passwords', () => {
    expect(checkPasswordPolicy('short1').ok).toBe(false);
    expect(checkPasswordPolicy('onlylettershere').ok).toBe(false);
    expect(checkPasswordPolicy('123456789012').ok).toBe(false);
    expect(checkPasswordPolicy('a1'.repeat(600)).ok).toBe(false); // > 1024
  });
  it('normalizes to NFC so equivalent forms match', () => {
    const composed = 'pässwörd mit ä und 1';
    const decomposed = 'pa\u0308sswo\u0308rd mit a\u0308 und 1';
    expect(normalizePassword(composed)).toBe(normalizePassword(decomposed));
  });
});

describe('unlock backoff (plan §7.5)', () => {
  it('is free for fewer than 5 failures', () => {
    expect(backoffMs(0)).toBe(0);
    expect(backoffMs(4)).toBe(0);
  });
  it('follows the 5s→300s schedule and caps', () => {
    expect(backoffMs(5)).toBe(5_000);
    expect(backoffMs(6)).toBe(10_000);
    expect(backoffMs(7)).toBe(30_000);
    expect(backoffMs(8)).toBe(60_000);
    expect(backoffMs(9)).toBe(120_000);
    expect(backoffMs(10)).toBe(300_000);
    expect(backoffMs(99)).toBe(300_000);
  });
  it('blocks until the delay elapses', () => {
    expect(canAttempt(5, 1_000, 2_000)).toEqual({ allowed: false, retryInMs: 4_000 });
    expect(canAttempt(5, 1_000, 6_000)).toEqual({ allowed: true });
    expect(canAttempt(5, null, 2_000)).toEqual({ allowed: true });
  });
  it('treats a future persisted timestamp as now', () => {
    expect(sanitizePersistedTimestamp(10_000, 5_000)).toBe(5_000);
    expect(sanitizePersistedTimestamp(1_000, 5_000)).toBe(1_000);
    expect(sanitizePersistedTimestamp(null, 5_000)).toBeNull();
    expect(canAttempt(5, 10_000, 5_000)).toEqual({ allowed: false, retryInMs: 5_000 });
  });
});
