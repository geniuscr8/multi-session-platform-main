import {
  AUDIT_EVENT_TYPES,
  type AuditDetail,
  type AuditEventType,
} from '../../shared/types.js';

/**
 * Audit sanitizer (plan §7.9): defense in depth behind the typed detail
 * allowlist. Strips user paths, email-like strings, token-like runs, and
 * password-like patterns from any string value; unknown keys dropped.
 */
const MAX_DETAIL_TEXT = 500;

const ALLOWED_FIELDS: ReadonlySet<string> = new Set([
  'label', 'url', 'group', 'tags', 'notes', 'pinned', 'email',
  'userAgent', 'adblockEnabled', 'healthCheckExempt', 'healthStatus',
]);
const ALLOWED_REASONS: ReadonlySet<string> = new Set(['expired', 'error', 'healthy', 'manual']);
const EVENT_TYPES: ReadonlySet<string> = new Set(AUDIT_EVENT_TYPES);

const PATTERNS: RegExp[] = [
  // Windows user paths and POSIX home paths
  /[A-Za-z]:\\[^\s"']+/g,
  /~\/(?:[^\s"']+)/g,
  /\/(?:home|Users)\/[^\s"']+/g,
  // Email-like strings
  /[^\s@]+@[^\s@]+\.[^\s@]+/g,
  // Long token-like runs
  /[A-Za-z0-9_\-+/=]{32,}/g,
  // password=..., "password": "..."
  /password\s*[:=]\s*\S+/gi,
];

export function sanitizeText(value: string): string {
  let out = value;
  for (const pattern of PATTERNS) {
    out = out.replace(pattern, '[redacted]');
  }
  return out.slice(0, MAX_DETAIL_TEXT);
}

/** Subjects are account/template/workspace IDs (slug or random hex). */
export function sanitizeSubjectId(subjectId: string | null): string | null {
  if (subjectId === null) return null;
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(subjectId) || /^[0-9a-f]{32}$/.test(subjectId)
    ? subjectId
    : null;
}

export function sanitizeAuditType(type: string): AuditEventType {
  return EVENT_TYPES.has(type) ? (type as AuditEventType) : 'settings.change';
}

export function sanitizeAuditDetail(detail: Record<string, unknown>): AuditDetail {
  const out: AuditDetail = {};
  if (typeof detail['code'] === 'string') out.code = sanitizeText(detail['code']);
  if (typeof detail['count'] === 'number' && Number.isFinite(detail['count'])) {
    out.count = detail['count'];
  }
  const field = detail['field'];
  if (typeof field === 'string' && ALLOWED_FIELDS.has(field)) {
    out.field = field as NonNullable<AuditDetail['field']>;
  }
  const reason = detail['reason'];
  if (typeof reason === 'string' && ALLOWED_REASONS.has(reason)) {
    out.reason = reason as NonNullable<AuditDetail['reason']>;
  }
  if (typeof detail['at'] === 'string') out.at = sanitizeText(detail['at']);
  if (typeof detail['source'] === 'string') out.source = sanitizeText(detail['source']);
  // Any string values under unknown keys are dropped entirely.
  return out;
}
