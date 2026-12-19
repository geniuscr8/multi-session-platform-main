import { describe, expect, it } from 'vitest';
import {
  sanitizeAuditDetail,
  sanitizeSubjectId,
  sanitizeText,
} from '../../../src/main/system/auditSanitizer.js';

describe('audit sanitizer (plan §7.9)', () => {
  it('strips Windows paths, emails, token runs, and password patterns', () => {
    const dirty =
      'failed for C:\\Users\\alice\\secret\\file.txt user@example.com token abcdefghijklmnopqrstuvwxyz0123456789 password=hunter2';
    const clean = sanitizeText(dirty);
    expect(clean).not.toContain('alice');
    expect(clean).not.toContain('user@example.com');
    expect(clean).not.toContain('abcdefghijklmnopqrstuvwxyz0123456789');
    expect(clean).not.toContain('hunter2');
    expect(clean).toContain('[redacted]');
  });

  it('caps text length', () => {
    expect(sanitizeText('word '.repeat(300))).toHaveLength(500);
  });

  it('keeps only allowlisted detail keys with valid enum values', () => {
    const detail = sanitizeAuditDetail({
      code: 'LOCK_WRONG_PASSWORD',
      count: 3,
      field: 'email',
      reason: 'expired',
      evil: 'drop-me@example.com',
      field2: 'label',
    });
    expect(detail).toEqual({
      code: 'LOCK_WRONG_PASSWORD',
      count: 3,
      field: 'email',
      reason: 'expired',
    });
    expect(sanitizeAuditDetail({ reason: 'bogus', field: 'nope' })).toEqual({});
  });

  it('sanitizes subject IDs to slug/hex shapes or null', () => {
    expect(sanitizeSubjectId('gmail-work')).toBe('gmail-work');
    expect(sanitizeSubjectId('a'.repeat(32))).toBe('a'.repeat(32));
    expect(sanitizeSubjectId('user@example.com')).toBeNull();
    expect(sanitizeSubjectId(null)).toBeNull();
  });
});
