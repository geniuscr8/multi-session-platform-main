import { describe, expect, it } from 'vitest';
import {
  isValidEmail,
  isValidUserAgent,
  normalizeUrl,
  validateAccount,
  validateConfig,
  validateGroup,
  validateWindowState,
} from '../../../src/main/accounts/validation.js';
import { defaultConfig, type Account } from '../../../src/shared/types.js';

export function validAccount(overrides: Partial<Account> = {}): Account {
  return {
    id: 'gmail-personal',
    partitionKey: 'a'.repeat(32),
    label: 'Gmail Personal',
    url: 'https://mail.google.com',
    group: null,
    tags: ['mail'],
    notes: null,
    pinned: false,
    sortOrder: 0,
    userAgent: null,
    adblockEnabled: false,
    healthCheckExempt: false,
    email: null,
    windowState: null,
    healthStatus: 'unknown',
    lastVerifiedAt: null,
    lastOpenedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    schemaVersion: 1,
    ...overrides,
  };
}

describe('URL normalization', () => {
  it('prepends https:// when no scheme', () => {
    expect(normalizeUrl('mail.google.com')).toBe('https://mail.google.com');
  });
  it('accepts http and https, rejects others', () => {
    expect(normalizeUrl('http://example.com')).toBe('http://example.com');
    expect(normalizeUrl('file:///etc/passwd')).toBeNull();
    expect(normalizeUrl('javascript:alert(1)')).toBeNull();
    expect(normalizeUrl('not a url')).toBeNull();
  });
});

describe('validateAccount (plan §7.1)', () => {
  it('accepts a valid account', () => {
    expect(validateAccount(validAccount()).ok).toBe(true);
  });
  it('rejects an empty label', () => {
    expect(validateAccount(validAccount({ label: '' }))).toMatchObject({
      ok: false,
      code: 'ACCOUNT_LABEL_INVALID',
    });
  });
  it('rejects a bad URL', () => {
    expect(validateAccount(validAccount({ url: 'https://' }))).toMatchObject({
      ok: false,
      code: 'ACCOUNT_URL_INVALID',
    });
    expect(validateAccount(validAccount({ url: 'not a url' }))).toMatchObject({
      ok: false,
      code: 'ACCOUNT_URL_INVALID',
    });
  });
  it('rejects reserved IDs', () => {
    expect(validateAccount(validAccount({ id: 'system' }))).toMatchObject({
      ok: false,
      code: 'ACCOUNT_ID_INVALID',
    });
  });
  it('rejects a malformed partition key', () => {
    expect(validateAccount(validAccount({ partitionKey: 'zz' }))).toMatchObject({
      ok: false,
      code: 'STORE_CORRUPT',
    });
  });
  it('rejects more than 20 tags', () => {
    const tags = Array.from({ length: 21 }, (_, i) => `t${i}`);
    expect(validateAccount(validAccount({ tags }))).toMatchObject({
      ok: false,
      code: 'IPC_PAYLOAD_INVALID',
    });
  });
  it('rejects notes over 2000 chars', () => {
    expect(validateAccount(validAccount({ notes: 'x'.repeat(2001) }))).toMatchObject({
      ok: false,
      code: 'IPC_PAYLOAD_INVALID',
    });
  });
  it('rejects an unknown schema version', () => {
    expect(validateAccount({ ...validAccount(), schemaVersion: 2 })).toMatchObject({
      ok: false,
      code: 'STORE_VERSION_UNSUPPORTED',
    });
  });
});

describe('validateWindowState (plan §7.2)', () => {
  it('accepts a valid state', () => {
    expect(
      validateWindowState({ x: 10, y: 20, width: 1200, height: 800, maximized: false, zoomLevel: 0 })
        .ok,
    ).toBe(true);
  });
  it('rejects width below 400 and height below 300', () => {
    expect(
      validateWindowState({ x: 0, y: 0, width: 399, height: 800, maximized: false, zoomLevel: 0 }).ok,
    ).toBe(false);
    expect(
      validateWindowState({ x: 0, y: 0, width: 800, height: 299, maximized: false, zoomLevel: 0 }).ok,
    ).toBe(false);
  });
  it('rejects zoom outside -5..+5', () => {
    expect(
      validateWindowState({ x: 0, y: 0, width: 800, height: 600, maximized: false, zoomLevel: 6 }).ok,
    ).toBe(false);
  });
});

describe('validateGroup (plan §7.3)', () => {
  it('accepts a valid group', () => {
    expect(
      validateGroup({
        id: 'work',
        label: 'Work',
        color: '#4f8cff',
        sortOrder: 0,
        createdAt: '2026-01-01T00:00:00.000Z',
        schemaVersion: 1,
      }).ok,
    ).toBe(true);
  });
  it('rejects bad IDs and colors', () => {
    const base = {
      id: 'work',
      label: 'Work',
      color: '#4f8cff',
      sortOrder: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      schemaVersion: 1,
    };
    expect(validateGroup({ ...base, id: '-bad' })).toMatchObject({
      ok: false,
      code: 'GROUP_ID_INVALID',
    });
    expect(validateGroup({ ...base, color: 'blue' })).toMatchObject({
      ok: false,
      code: 'IPC_PAYLOAD_INVALID',
    });
  });
});

describe('validateConfig (plan §7.8)', () => {
  it('accepts the defaults', () => {
    expect(validateConfig(defaultConfig()).ok).toBe(true);
  });
  it('rejects autoLockMinutes 999', () => {
    expect(validateConfig({ ...defaultConfig(), autoLockMinutes: 999 })).toMatchObject({
      ok: false,
      code: 'CONFIG_VALUE_INVALID',
    });
  });
  it('rejects telemetryEnabled true', () => {
    expect(validateConfig({ ...defaultConfig(), telemetryEnabled: true })).toMatchObject({
      ok: false,
      code: 'CONFIG_VALUE_INVALID',
    });
  });
  it('rejects wrong schema version', () => {
    expect(validateConfig({ ...defaultConfig(), schemaVersion: 2 }).ok).toBe(false);
  });
  it('rejects out-of-range intervals and retention', () => {
    expect(validateConfig({ ...defaultConfig(), healthCheckMinutes: 5 }).ok).toBe(false);
    expect(validateConfig({ ...defaultConfig(), backupIntervalHours: 0 }).ok).toBe(false);
    expect(validateConfig({ ...defaultConfig(), auditMaxEntries: 999 }).ok).toBe(false);
  });
});

describe('user agent and email', () => {
  it('accepts Mozilla/ printable ASCII only', () => {
    expect(isValidUserAgent('Mozilla/5.0 (Windows NT 10.0) Chrome/130')).toBe(true);
    expect(isValidUserAgent('Mozilla/5.0\u0000evil')).toBe(false);
    expect(isValidUserAgent('Chrome/130')).toBe(false);
    expect(isValidUserAgent('x'.repeat(513))).toBe(false);
  });
  it('validates basic email shape', () => {
    expect(isValidEmail('a@b.co')).toBe(true);
    expect(isValidEmail(' nope ')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
  });
});
