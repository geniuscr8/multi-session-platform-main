import { describe, expect, it } from 'vitest';
import {
  derivePartition,
  isValidPartitionKey,
  newPartitionKey,
  slug,
  uniqueSlug,
  validateAccountId,
} from '../../../src/main/sessions/partitions.js';
import type { RandomBytesSource } from '../../../src/main/sessions/partitions.js';

class CountingRandom implements RandomBytesSource {
  private n = 0;
  bytes(count: number): Uint8Array {
    this.n += 1;
    const out = new Uint8Array(count);
    let value = this.n;
    for (let i = count - 1; i >= 0; i -= 1) {
      out[i] = value & 0xff;
      value = Math.floor(value / 256);
    }
    return out;
  }
}

describe('partition keys (plan §7.4, D-04)', () => {
  it('produces 32 lowercase hex characters', () => {
    const key = newPartitionKey(new CountingRandom());
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(isValidPartitionKey(key)).toBe(true);
  });

  it('is unique over 10,000 generations', () => {
    const random = new CountingRandom();
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i += 1) {
      seen.add(newPartitionKey(random));
    }
    expect(seen.size).toBe(10_000);
  });

  it('derives the persist: partition name', () => {
    expect(derivePartition('ab'.repeat(16))).toBe(`persist:${'ab'.repeat(16)}`);
  });
});

describe('account ID slugs (plan §7.4)', () => {
  it('slugs a label with accents and dashes', () => {
    expect(slug('Gmail – Personal')).toBe('gmail-personal');
    expect(slug('Café Compte')).toBe('cafe-compte');
  });

  it('falls back to account for empty or reserved results', () => {
    expect(slug('!!!')).toBe('account');
    expect(slug('system')).toBe('account');
    expect(slug('a')).toBe('account');
  });

  it('appends -1, -2 on collision via uniqueSlug', () => {
    const existing = new Set(['gmail-personal']);
    expect(uniqueSlug('Gmail – Personal', existing)).toBe('gmail-personal-1');
    existing.add('gmail-personal-1');
    expect(uniqueSlug('Gmail – Personal', existing)).toBe('gmail-personal-2');
  });

  it('keeps 60-char limit when suffixing', () => {
    const long = 'a'.repeat(60);
    const result = uniqueSlug(long, new Set([long]));
    expect(result.length).toBeLessThanOrEqual(60);
    expect(result.endsWith('-1')).toBe(true);
  });

  it('validates user IDs and rejects reserved ones', () => {
    expect(validateAccountId('gmail-personal').ok).toBe(true);
    expect(validateAccountId('ab').ok).toBe(false); // too short
    expect(validateAccountId('system').ok).toBe(false); // reserved
    expect(validateAccountId('has--double').ok).toBe(false);
    expect(validateAccountId('-leading').ok).toBe(false);
    expect(validateAccountId('UPPER').ok).toBe(false);
  });
});
