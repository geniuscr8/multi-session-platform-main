import { AppError } from '../../shared/errors.js';
import { writeAtomic } from '../accounts/atomicWrite.js';
import type { ClockPort, FileSystemPort, RandomSource } from '../platform/types.js';
import type { AppPaths } from '../system/paths.js';
import { generateArk, unwrapArk, wrapArk, type WrappedKey } from './keyHierarchy.js';
import { normalizePassword } from './masterPassword.js';

/**
 * `master.keyhdr` (plan §7.5): KDF parameters, salt, wrapped ARK, and
 * unlock failure counters. No verifier, no plaintext keys.
 *
 * Password derivation is injected via KdfPort so the Argon2id
 * implementation (hash-wasm, D-03) can be benchmarked and swapped at
 * Phase 16 without touching this logic. There is deliberately no
 * weaker fallback.
 */
export interface KdfParams {
  memoryKiB: number;
  iterations: number;
  parallelism: number;
  outputBytes: number;
}

export const ARGON2ID_BASELINE: KdfParams = {
  memoryKiB: 64 * 1024,
  iterations: 3,
  parallelism: 1,
  outputBytes: 32,
};

export interface KdfPort {
  derive(password: string, salt: Uint8Array, params: KdfParams): Promise<Uint8Array>;
}

export interface KeyHeader {
  version: 1;
  keyHierarchyVersion: 1;
  kdf: {
    algorithm: 'argon2id';
    memoryKiB: number;
    iterations: number;
    parallelism: number;
    salt: string; // base64
  };
  wrappedArk: WrappedKey;
  failureCount: number;
  lastFailureAt: string | null;
}

export interface KeyHeaderDeps {
  fs: FileSystemPort;
  random: RandomSource;
  kdf: KdfPort;
  clock: ClockPort;
  paths: AppPaths;
}

const SALT_BYTES = 16;
const MARKER_FILE = 'password-change.json';

const toB64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
const fromB64 = (value: string): Uint8Array => new Uint8Array(Buffer.from(value, 'base64'));

function freshParams(salt: Uint8Array): KeyHeader['kdf'] {
  return {
    algorithm: 'argon2id',
    memoryKiB: ARGON2ID_BASELINE.memoryKiB,
    iterations: ARGON2ID_BASELINE.iterations,
    parallelism: ARGON2ID_BASELINE.parallelism,
    salt: toB64(salt),
  };
}

function paramsOf(header: KeyHeader): KdfParams {
  return {
    memoryKiB: header.kdf.memoryKiB,
    iterations: header.kdf.iterations,
    parallelism: header.kdf.parallelism,
    outputBytes: 32,
  };
}

async function deriveKek(
  password: string,
  salt: Uint8Array,
  params: KdfParams,
  kdf: KdfPort,
): Promise<Uint8Array> {
  const kek = await kdf.derive(normalizePassword(password), salt, params);
  if (kek.length !== 32) throw new AppError('CRYPTO_KDF_FAILED');
  return kek;
}

/** Setup: generate a random ARK and wrap it under a password-derived KEK. */
export async function createKeyHeader(
  password: string,
  deps: KeyHeaderDeps,
): Promise<{ header: KeyHeader; ark: Uint8Array }> {
  const ark = generateArk(deps.random);
  const salt = deps.random.bytes(SALT_BYTES);
  const kek = await deriveKek(password, salt, ARGON2ID_BASELINE, deps.kdf);
  const header: KeyHeader = {
    version: 1,
    keyHierarchyVersion: 1,
    kdf: freshParams(salt),
    wrappedArk: wrapArk(ark, kek, deps.random),
    failureCount: 0,
    lastFailureAt: null,
  };
  return { header, ark };
}

/** Verify a password by unwrapping. Failure throws LOCK_WRONG_PASSWORD. */
export async function unlockWithPassword(
  password: string,
  header: KeyHeader,
  deps: Pick<KeyHeaderDeps, 'kdf'>,
): Promise<Uint8Array> {
  const kek = await deriveKek(password, fromB64(header.kdf.salt), paramsOf(header), deps.kdf);
  try {
    return unwrapArk(header.wrappedArk, kek);
  } catch (error) {
    if (error instanceof AppError && error.code === 'CRYPTO_KEY_UNWRAP_FAILED') {
      throw new AppError('LOCK_WRONG_PASSWORD');
    }
    throw error;
  }
}

export function serializeKeyHeader(header: KeyHeader): string {
  return `${JSON.stringify(header, null, 2)}\n`;
}

export function parseKeyHeader(raw: string): KeyHeader {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    throw new AppError('STORE_CORRUPT', 'master.keyhdr is not valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new AppError('STORE_CORRUPT', 'master.keyhdr is malformed');
  }
  const value = parsed as Record<string, unknown>;
  if (value['version'] !== 1) throw new AppError('STORE_VERSION_UNSUPPORTED');
  const kdf = value['kdf'] as Record<string, unknown> | undefined;
  const wrapped = value['wrappedArk'] as Record<string, unknown> | undefined;
  if (
    kdf === undefined ||
    wrapped === undefined ||
    kdf['algorithm'] !== 'argon2id' ||
    typeof kdf['salt'] !== 'string' ||
    typeof kdf['memoryKiB'] !== 'number' ||
    typeof kdf['iterations'] !== 'number' ||
    typeof kdf['parallelism'] !== 'number' ||
    typeof wrapped['nonce'] !== 'string' ||
    typeof wrapped['ciphertext'] !== 'string' ||
    typeof wrapped['tag'] !== 'string'
  ) {
    throw new AppError('STORE_CORRUPT', 'master.keyhdr is malformed');
  }
  return {
    version: 1,
    keyHierarchyVersion: 1,
    kdf: {
      algorithm: 'argon2id',
      memoryKiB: kdf['memoryKiB'],
      iterations: kdf['iterations'],
      parallelism: kdf['parallelism'],
      salt: kdf['salt'],
    },
    wrappedArk: {
      version: 1,
      nonce: wrapped['nonce'],
      ciphertext: wrapped['ciphertext'],
      tag: wrapped['tag'],
    },
    failureCount: typeof value['failureCount'] === 'number' ? value['failureCount'] : 0,
    lastFailureAt: typeof value['lastFailureAt'] === 'string' ? value['lastFailureAt'] : null,
  };
}

/** Marker path for the password-change journal transaction. */
function markerPath(paths: AppPaths): string {
  return `${paths.transactionsDir}/${MARKER_FILE}`;
}

/**
 * Journaled password change (plan §7.5). The ARK is unchanged; only its
 * wrapping changes. Commit point: rename `.new` over `master.keyhdr`.
 */
export async function changePassword(
  oldPassword: string,
  newPassword: string,
  currentHeader: KeyHeader,
  deps: KeyHeaderDeps,
): Promise<KeyHeader> {
  const { fs, random, kdf, paths } = deps;
  const ark = await unlockWithPassword(oldPassword, currentHeader, { kdf });

  await fs.mkdir(paths.transactionsDir);
  await writeAtomic(
    fs,
    markerPath(paths),
    `${JSON.stringify({ operation: 'password-change', createdAt: deps.clock.nowIso() })}\n`,
  );

  const salt = random.bytes(SALT_BYTES);
  const kek = await deriveKek(newPassword, salt, ARGON2ID_BASELINE, kdf);
  const next: KeyHeader = {
    version: 1,
    keyHierarchyVersion: 1,
    kdf: freshParams(salt),
    wrappedArk: wrapArk(ark, kek, random),
    failureCount: currentHeader.failureCount,
    lastFailureAt: currentHeader.lastFailureAt,
  };

  await writeAtomic(fs, paths.masterKeyHeaderNewFile, serializeKeyHeader(next));

  // Verify the new wrapping before the commit point.
  const verify = parseKeyHeader(await fs.readText(paths.masterKeyHeaderNewFile));
  await unlockWithPassword(newPassword, verify, { kdf });

  await fs.rename(paths.masterKeyHeaderNewFile, paths.masterKeyHeaderFile);
  await fs.remove(markerPath(paths));
  return next;
}

/**
 * Startup recovery for an interrupted password change:
 * marker + `.new` present → roll back by deleting `.new`.
 * Marker without `.new` → the rename already committed (or never
 * started); just clear the marker.
 */
export async function recoverInterruptedPasswordChange(
  deps: Pick<KeyHeaderDeps, 'fs' | 'paths'>,
): Promise<'rolled-back' | 'completed' | 'none'> {
  const { fs, paths } = deps;
  const marker = markerPath(paths);
  if (!(await fs.exists(marker))) return 'none';
  if (await fs.exists(paths.masterKeyHeaderNewFile)) {
    await fs.remove(paths.masterKeyHeaderNewFile);
    await fs.remove(marker);
    return 'rolled-back';
  }
  await fs.remove(marker);
  return 'completed';
}
