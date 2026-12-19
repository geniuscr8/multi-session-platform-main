import { describe, expect, it } from 'vitest';
import { groupSegments, healthSegments } from '../../../src/renderer/dashboard/dashboardData.js';
import type { Account, Group } from '../../../src/shared/types.js';

function account(overrides: Partial<Account>): Account {
  return {
    id: 'a',
    partitionKey: 'a'.repeat(32),
    label: 'A',
    url: 'https://a.example',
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

const groups: Group[] = [
  { id: 'work', label: 'Work', color: '#111111', sortOrder: 0, createdAt: '2026-01-01T00:00:00.000Z', schemaVersion: 1 },
  { id: 'personal', label: 'Personal', color: '#222222', sortOrder: 1, createdAt: '2026-01-01T00:00:00.000Z', schemaVersion: 1 },
];

describe('dashboard aggregation', () => {
  it('builds health segments in stable order and drops zeros', () => {
    const segments = healthSegments([
      account({ id: 'a', healthStatus: 'healthy' }),
      account({ id: 'b', healthStatus: 'healthy' }),
      account({ id: 'c', healthStatus: 'expired' }),
      account({ id: 'd', healthStatus: 'unknown' }),
    ]);
    expect(segments.map((s) => [s.label, s.value])).toEqual([
      ['Healthy', 2],
      ['Expired', 1],
      ['Unknown', 1],
    ]);
  });

  it('returns [] for no accounts', () => {
    expect(healthSegments([])).toEqual([]);
    expect(groupSegments([], groups)).toEqual([]);
  });

  it('counts accounts per group with ungrouped last', () => {
    const segments = groupSegments(
      [
        account({ id: 'a', group: 'work' }),
        account({ id: 'b', group: 'work' }),
        account({ id: 'c', group: 'personal' }),
        account({ id: 'd', group: null }),
        account({ id: 'e', group: 'deleted-group' }),
      ],
      groups,
    );
    expect(segments.map((s) => [s.label, s.value])).toEqual([
      ['Work', 2],
      ['Personal', 1],
      ['Ungrouped', 1],
    ]);
  });
});
