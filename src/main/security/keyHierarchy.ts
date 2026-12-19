import { createCipheriv, createDecipheriv, hkdfSync } from 'node:crypto';
import { AppError } from '../../shared/errors.js';
import type { RandomSource } from '../platform/types.js';

/**
 * Key hierarchy (plan §7.5): a random 32-byte application root key (ARK)
 * is wrapped by a key-encryption key (KEK). Store keys are HKDF-derived
 * from the ARK with domain-separated labels. The ARK is never persisted
 * in plaintext.
 */
export interface WrappedKey {
  version: 1;
  nonce: string; // base64, 12 bytes
  ciphertext: string; // base64
  tag: string; // base64
}

export const ARK_BYTES = 32;
const KEK_BYTES = 32;
const NONCE_BYTES = 12;
const KEY_HEADER_AAD = Buffer.from('msp/v1/keyhdr', 'utf8');

const toB64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString('base64');
const fromB64 = (value: string): Buffer => Buffer.from(value, 'base64');

/** Generate a fresh random ARK. */
export function generateArk(random: RandomSource): Uint8Array {
  return random.bytes(ARK_BYTES);
}

/** Wrap the ARK under the KEK with AES-256-GCM. */
export function wrapArk(ark: Uint8Array, kek: Uint8Array, random: RandomSource): WrappedKey {
  if (ark.length !== ARK_BYTES || kek.length !== KEK_BYTES) {
    throw new AppError('CRYPTO_FORMAT_UNSUPPORTED');
  }
  const nonce = random.bytes(NONCE_BYTES);
  const cipher = createCipheriv('aes-256-gcm', kek, nonce);
  cipher.setAAD(KEY_HEADER_AAD);
  const ciphertext = Buffer.concat([cipher.update(ark), cipher.final()]);
  return {
    version: 1,
    nonce: toB64(nonce),
    ciphertext: toB64(ciphertext),
    tag: toB64(cipher.getAuthTag()),
  };
}

/**
 * Unwrap the ARK. A failed unwrap IS the password verification
 * (plan §7.5: there is no separate verifier).
 */
export function unwrapArk(wrapped: WrappedKey, kek: Uint8Array): Uint8Array {
  if (wrapped.version !== 1) throw new AppError('CRYPTO_KEY_VERSION_UNSUPPORTED');
  if (kek.length !== KEK_BYTES) throw new AppError('CRYPTO_KEY_UNWRAP_FAILED');
  try {
    const decipher = createDecipheriv('aes-256-gcm', kek, fromB64(wrapped.nonce));
    decipher.setAAD(KEY_HEADER_AAD);
    decipher.setAuthTag(fromB64(wrapped.tag));
    const plaintext = Buffer.concat([
      decipher.update(fromB64(wrapped.ciphertext)),
      decipher.final(),
    ]);
    if (plaintext.length !== ARK_BYTES) throw new AppError('CRYPTO_KEY_UNWRAP_FAILED');
    return new Uint8Array(plaintext);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('CRYPTO_KEY_UNWRAP_FAILED');
  }
}

/** Derive a 32-byte store key from the ARK (label from STORE_KEY_LABELS). */
export function deriveStoreKey(ark: Uint8Array, label: string): Uint8Array {
  if (ark.length !== ARK_BYTES || label.length === 0) {
    throw new AppError('CRYPTO_FORMAT_UNSUPPORTED');
  }
  const out = hkdfSync('sha256', Buffer.from(ark), Buffer.alloc(0), Buffer.from(label, 'utf8'), 32);
  return new Uint8Array(out);
}

/** Best-effort zeroing of key material (JS cannot guarantee this fully). */
export function zeroize(view: Uint8Array): void {
  view.fill(0);
}
