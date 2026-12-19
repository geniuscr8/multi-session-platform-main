import type { Account, HealthStatus } from '../../shared/types.js';

/**
 * Health classification table (plan §7.12, D-08): by URL, redirect chain,
 * and status only. The DOM is never inspected and no scripts run.
 */
const DEFAULT_LOGIN_PATTERNS = [
  '/login',
  '/signin',
  '/sign-in',
  '/auth',
  '/servicelogin',
  '/i/flow/login',
  '/ap/signin',
  '/accounts/login',
] as const;

const HOST_LOGIN_PATTERNS: Record<string, readonly string[]> = {
  'github.com': ['/login'],
  'accounts.google.com': ['/servicelogin', '/signin'],
  'login.live.com': ['/'],
  'facebook.com': ['/login'],
  'x.com': ['/i/flow/login'],
  'linkedin.com': ['/login', '/authwall'],
  'amazon.com': ['/ap/signin'],
  'instagram.com': ['/accounts/login'],
};

export function loginPatternsFor(accountUrl: string): readonly string[] {
  const host = ((): string => {
    try {
      return new URL(accountUrl).hostname.toLowerCase();
    } catch {
      return '';
    }
  })();
  if (host === '') return DEFAULT_LOGIN_PATTERNS;
  const extra = HOST_LOGIN_PATTERNS[host] ?? [];
  return [...extra, ...DEFAULT_LOGIN_PATTERNS];
}

export function matchesLoginPattern(url: string, accountUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const path = `${parsed.pathname}${parsed.search}`.toLowerCase();
  return loginPatternsFor(accountUrl).some((pattern) => path.includes(pattern));
}

export function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

export interface ClassifyInput {
  accountUrl: string;
  finalUrl: string;
  /** HTTP status of the main response, or 0 when unknown/timed out. */
  status: number;
}

export function classifyHealth(input: ClassifyInput): HealthStatus {
  const isLogin = matchesLoginPattern(input.finalUrl, input.accountUrl);
  if (isLogin) return 'expired';
  if (input.status === 401) return 'error';
  if (input.status >= 200 && input.status < 300) {
    return sameOrigin(input.finalUrl, input.accountUrl) ? 'healthy' : 'error';
  }
  return 'error';
}

export type { Account };
