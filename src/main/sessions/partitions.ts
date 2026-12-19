import type { ErrorCode } from '../../shared/errorCodes.js';

/**
 * Partition identity (plan §7.4). Opaque random keys keep site and account
 * identity out of plaintext filenames (D-04).
 */
export interface RandomBytesSource {
  bytes(count: number): Uint8Array;
}

const RESERVED_IDS = new Set([
  'all',
  'ungrouped',
  'default',
  'system',
  'admin',
  'root',
  'pinned',
]);

const ACCOUNT_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/;
const HEX32 = /^[0-9a-f]{32}$/;

export function isReservedId(id: string): boolean {
  return RESERVED_IDS.has(id);
}

/** Slug generation per plan §7.4 steps 1–7. Collision suffix is uniqueSlug. */
export function slug(label: string): string {
  let out = label
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 60);
  out = out.replace(/^-+|-+$/g, '');
  if (out.length < 3 || isReservedId(out)) return 'account';
  return out;
}

/** slug() plus `-1`, `-2`, … when the ID is already taken (60 char limit kept). */
export function uniqueSlug(label: string, existingIds: ReadonlySet<string>): string {
  const base = slug(label);
  if (!existingIds.has(base)) return base;
  for (let n = 1; ; n += 1) {
    const suffix = `-${n}`;
    const candidate = `${base.slice(0, 60 - suffix.length)}${suffix}`;
    if (!existingIds.has(candidate)) return candidate;
  }
}

/** Validate a user-visible account ID (plan §7.4). Reserved IDs rejected. */
export function validateAccountId(id: string): { ok: true } | { ok: false; code: ErrorCode } {
  if (
    !ACCOUNT_ID_PATTERN.test(id) ||
    id.includes('--') ||
    isReservedId(id)
  ) {
    return { ok: false, code: 'ACCOUNT_ID_INVALID' };
  }
  return { ok: true };
}

/** 16 random bytes as 32 lowercase hex characters. */
export function newPartitionKey(random: RandomBytesSource): string {
  return Array.from(random.bytes(16), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isValidPartitionKey(key: string): boolean {
  return HEX32.test(key);
}

/** Electron partition name for a partition key. */
export function derivePartition(partitionKey: string): string {
  return `persist:${partitionKey}`;
}
