import { describe, expect, it } from 'vitest';
import {
  classifyHealth,
  loginPatternsFor,
  matchesLoginPattern,
} from '../../../src/main/sessions/healthTable.js';
import type { Account } from '../../../src/shared/types.js';

const ACCOUNT_URL = 'https://mail.google.com/mail/u/0/#inbox';

describe('health classification (plan §7.12, D-08)', () => {
  it('healthy: 2xx on the expected origin without a login redirect', () => {
    expect(
      classifyHealth({ accountUrl: ACCOUNT_URL, finalUrl: 'https://mail.google.com/mail/u/0/#inbox', status: 200 }),
    ).toBe('healthy');
  });

  it('expired: redirect or final URL matches a login pattern', () => {
    expect(
      classifyHealth({
        accountUrl: ACCOUNT_URL,
        finalUrl: 'https://accounts.google.com/ServiceLogin?continue=https://mail.google.com',
        status: 302,
      }),
    ).toBe('expired');
    expect(
      classifyHealth({ accountUrl: 'https://github.com/', finalUrl: 'https://github.com/login', status: 200 }),
    ).toBe('expired');
    expect(matchesLoginPattern('https://example.com/signin?next=/home', 'https://example.com/')).toBe(true);
  });

  it('error: timeouts (0), 5xx, cross-origin landings, and bare 401', () => {
    expect(classifyHealth({ accountUrl: ACCOUNT_URL, finalUrl: ACCOUNT_URL, status: 0 })).toBe('error');
    expect(classifyHealth({ accountUrl: ACCOUNT_URL, finalUrl: ACCOUNT_URL, status: 503 })).toBe('error');
    expect(classifyHealth({ accountUrl: ACCOUNT_URL, finalUrl: 'https://other.example/', status: 200 })).toBe('error');
    expect(classifyHealth({ accountUrl: ACCOUNT_URL, finalUrl: ACCOUNT_URL, status: 401 })).toBe('error');
  });

  it('includes per-host patterns', () => {
    expect(loginPatternsFor('https://x.com/home')).toContain('/i/flow/login');
    expect(loginPatternsFor('https://unknown.example/')).toContain('/login');
  });

  it('keeps Account type import shape-free', () => {
    const check: Account['healthStatus'] = classifyHealth({
      accountUrl: ACCOUNT_URL,
      finalUrl: ACCOUNT_URL,
      status: 200,
    });
    expect(check).toBe('healthy');
  });
});
