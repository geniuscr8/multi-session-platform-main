import { createCipheriv, createDecipheriv } from 'node:crypto';
import { ENVELOPE } from '../../shared/constants.js';
import { AppError } from '../../shared/errors.js';
import type { RandomSource } from '../platform/types.js';

/**
 * Encrypted-store envelope (plan §7.5, frozen layout):
 *   magic(4 = "MSP1") | formatVersion(u16 LE = 1) | keyId(u16 LE)
 *   | IV(12) | ciphertext | tag(16)
 * AAD covers magic, formatVersion, keyId, and IV. Lengths and magic are
 * validated before decryption; ciphertext is never parsed before the tag
 * verifies.
 */
export type KeyId = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Numeric key IDs per store (domain-separated HKDF labels in constants). */
export const KEY_IDS = {
  accounts: 1,
  groups: 2,
  config: 3,
  audit: 4,
  workspaces: 5,
  templates: 6,
  lastSession: 7,
} as const satisfies Record<string, KeyId>;

const KEY_BYTES = 32;

export function encryptEnvelope(
  plaintext: Uint8Array,
  key: Uint8Array,
  keyId: KeyId,
  random: RandomSource,
  aadSuffix?: string,
): Uint8Array {
  if (key.length !== KEY_BYTES) throw new AppError('CRYPTO_FORMAT_UNSUPPORTED');
  const iv = random.bytes(ENVELOPE.ivBytes);
  const header = Buffer.alloc(ENVELOPE.headerBytes);
  header.write(ENVELOPE.magic, 0, 'ascii');
  header.writeUInt16LE(ENVELOPE.formatVersion, ENVELOPE.formatVersionOffset);
  header.writeUInt16LE(keyId, ENVELOPE.keyIdOffset);
  Buffer.from(iv).copy(header, ENVELOPE.ivOffset);

  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aadSuffix === undefined ? header : Buffer.concat([header, Buffer.from(aadSuffix, 'utf8')]));
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  return new Uint8Array(Buffer.concat([header, ciphertext, cipher.getAuthTag()]));
}

export function decryptEnvelope(
  envelope: Uint8Array,
  key: Uint8Array,
  keyId: KeyId,
  aadSuffix?: string,
): Uint8Array {
  if (key.length !== KEY_BYTES) throw new AppError('CRYPTO_DECRYPT_FAILED');
  if (envelope.length < ENVELOPE.headerBytes + ENVELOPE.tagBytes) {
    throw new AppError('CRYPTO_FORMAT_UNSUPPORTED');
  }
  const buf = Buffer.from(envelope);
  if (buf.subarray(0, ENVELOPE.magicBytes).toString('ascii') !== ENVELOPE.magic) {
    throw new AppError('CRYPTO_FORMAT_UNSUPPORTED');
  }
  if (buf.readUInt16LE(ENVELOPE.formatVersionOffset) !== ENVELOPE.formatVersion) {
    throw new AppError('CRYPTO_FORMAT_UNSUPPORTED');
  }
  if (buf.readUInt16LE(ENVELOPE.keyIdOffset) !== keyId) {
    throw new AppError('CRYPTO_KEY_VERSION_UNSUPPORTED');
  }

  const header = buf.subarray(0, ENVELOPE.headerBytes);
  const iv = buf.subarray(ENVELOPE.ivOffset, ENVELOPE.ivOffset + ENVELOPE.ivBytes);
  const tag = buf.subarray(buf.length - ENVELOPE.tagBytes);
  const ciphertext = buf.subarray(ENVELOPE.headerBytes, buf.length - ENVELOPE.tagBytes);

  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(aadSuffix === undefined ? header : Buffer.concat([header, Buffer.from(aadSuffix, 'utf8')]));
    decipher.setAuthTag(tag);
    return new Uint8Array(Buffer.concat([decipher.update(ciphertext), decipher.final()]));
  } catch {
    throw new AppError('CRYPTO_TAG_MISMATCH');
  }
}
