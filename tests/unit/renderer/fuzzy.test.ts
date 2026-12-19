import { describe, expect, it } from 'vitest';
import { fuzzyFilter, fuzzyScore } from '../../../src/renderer/shared/fuzzy.js';

describe('fuzzy scoring (plan Phase 11)', () => {
  it('ranks exact prefix above word-start above substring above subsequence', () => {
    expect(fuzzyScore('gm', 'gmail')).toBeGreaterThan(fuzzyScore('gm', 'x gmail'));
    expect(fuzzyScore('gm', 'x gmail')).toBeGreaterThan(fuzzyScore('gm', 'xgmaily'));
    expect(fuzzyScore('gm', 'xgmaily')).toBeGreaterThan(fuzzyScore('gm', 'g---m'));
    expect(fuzzyScore('gm', 'nope')).toBe(-1);
  });

  it('is case-insensitive and accent-insensitive', () => {
    expect(fuzzyScore('CAFE', 'Café')).toBeGreaterThan(0);
    expect(fuzzyScore('gmail', 'GMAIL')).toBe(1000);
  });

  it('filters and ranks a mixed list', () => {
    const items = ['GitHub', 'Gmail Work', 'Bank', 'Google Drive'];
    const results = fuzzyFilter(items, 'gm', (s) => [s]);
    expect(results[0]?.item).toBe('Gmail Work');
    expect(results.map((r) => r.item)).not.toContain('Bank');
  });

  it('returns all items unscored for an empty query', () => {
    const results = fuzzyFilter(['a', 'b'], '  ', (s) => [s]);
    expect(results).toHaveLength(2);
    expect(results[0]?.score).toBe(0);
  });

  it('stays fast over 500 accounts', () => {
    const items = Array.from({ length: 500 }, (_, i) => `Account number ${i} gmail`);
    const start = performance.now();
    const results = fuzzyFilter(items, 'gm', (s) => [s]);
    const elapsed = performance.now() - start;
    expect(results.length).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(16 * 500);
  });
});
