import { describe, expect, it } from 'vitest';
import { BACKUP_MAGIC, ENVELOPE, MAGIC } from '../../../src/shared/constants.js';

describe('shared constants', () => {
  it('MAGIC is MSP1 (smoke test, plan Phase 2)', () => {
    expect(MAGIC).toBe('MSP1');
    expect(ENVELOPE.magic).toBe(MAGIC);
    expect(ENVELOPE.headerBytes).toBe(20);
  });

  it('BACKUP_MAGIC is MSBK', () => {
    expect(BACKUP_MAGIC).toBe('MSBK');
  });
});
