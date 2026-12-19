import { describe, expect, it } from 'vitest';
import {
  applyVisibleReorder,
  filterAccounts,
} from '../../../src/renderer/dashboard/dashboardData.js';
import { resolveTheme } from '../../../src/renderer/shared/theme.js';
import type { Account } from '../../../src/shared/types.js';

function account(overrides: Partial<Account>): Account {
  return {
    id: 'a',
    partitionKey: 'a'.repeat(32),
    label: 'Alpha',
    url: 'https://alpha.example',
    group: null,
    tags: [],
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

describe('account filtering (plan Phase 10)', () => {
  const accounts = [
    account({ id: 'a', label: 'Gmail Work', url: 'https://mail.google.com', tags: ['mail'], sortOrder: 2 }),
    account({ id: 'b', label: 'GitHub', url: 'https://github.com', group: 'work', pinned: true, sortOrder: 1 }),
    account({ id: 'c', label: 'Bank', url: 'https://bank.example', notes: 'finance monthly', sortOrder: 0 }),
  ];

  it('puts pinned first, then sortOrder', () => {
    const visible = filterAccounts(accounts, { groupFilter: null, query: '' });
    expect(visible.map((a) => a.id)).toEqual(['b', 'c', 'a']);
  });

  it('filters by group and pinned pseudo-filter', () => {
    expect(filterAccounts(accounts, { groupFilter: 'work', query: '' }).map((a) => a.id)).toEqual(['b']);
    expect(filterAccounts(accounts, { groupFilter: 'pinned', query: '' }).map((a) => a.id)).toEqual(['b']);
  });

  it('searches label, host, tags, and notes case-insensitively', () => {
    expect(filterAccounts(accounts, { groupFilter: null, query: 'MAIL' }).map((a) => a.id)).toEqual(['a']);
    expect(filterAccounts(accounts, { groupFilter: null, query: 'finance' }).map((a) => a.id)).toEqual(['c']);
    expect(filterAccounts(accounts, { groupFilter: null, query: 'github.com' }).map((a) => a.id)).toEqual(['b']);
    expect(filterAccounts(accounts, { groupFilter: null, query: 'zzz' })).toEqual([]);
  });
});

describe('visible reorder (plan Phase 10)', () => {
  it('reorders only visible items, preserving hidden positions', () => {
    const all = ['a', 'b', 'c', 'd', 'e'];
    // visible subset in displayed order: b, d (say filtered). User drags d above b.
    expect(applyVisibleReorder(all, ['d', 'b'])).toEqual(['a', 'd', 'c', 'b', 'e']);
    expect(applyVisibleReorder(all, ['b', 'd'])).toEqual(all);
  });
});

describe('theme resolution (plan Phase 10)', () => {
  it('resolves system from the OS preference', () => {
    expect(resolveTheme('system', true)).toBe('dark');
    expect(resolveTheme('system', false)).toBe('light');
    expect(resolveTheme('high-contrast', true)).toBe('high-contrast');
    expect(resolveTheme('dark', false)).toBe('dark');
  });
});
