import { describe, expect, it } from 'vitest';
import {
  KEY_IDS,
  decryptEnvelope,
  encryptEnvelope,
} from '../../../src/main/security/encryption.js';
import { ENVELOPE } from '../../../src/shared/constants.js';
import { FakeRandom } from '../../helpers/fakes.js';

const KEY = new Uint8Array(32).fill(5);
const PLAINTEXT = new TextEncoder().encode('{"accounts":[],"secret":"nope"}');

function make(): { envelope: Uint8Array; random: FakeRandom } {
  const random = new FakeRandom();
  return { envelope: encryptEnvelope(PLAINTEXT, KEY, KEY_IDS.accounts, random), random };
}

function flip(envelope: Uint8Array, index: number): Uint8Array {
  const copy = envelope.slice();
  copy[index] = (copy[index] ?? 0) ^ 0xff;
  return copy;
}

describe('MSP1 envelope (plan §7.5)', () => {
  it('round-trips and follows the frozen layout', () => {
    const { envelope } = make();
    expect(Buffer.from(envelope.subarray(0, 4)).toString('ascii')).toBe('MSP1');
    expect(envelope.length).toBe(ENVELOPE.headerBytes + PLAINTEXT.length + ENVELOPE.tagBytes);
    expect(decryptEnvelope(envelope, KEY, KEY_IDS.accounts)).toEqual(PLAINTEXT);
  });

  it('detects tampering in every region', () => {
    const { envelope } = make();
    const cases: Array<[string, number, string]> = [
      ['magic', 0, 'CRYPTO_FORMAT_UNSUPPORTED'],
      ['format version', ENVELOPE.formatVersionOffset, 'CRYPTO_FORMAT_UNSUPPORTED'],
      ['key id', ENVELOPE.keyIdOffset, 'CRYPTO_KEY_VERSION_UNSUPPORTED'],
      ['IV', ENVELOPE.ivOffset, 'CRYPTO_TAG_MISMATCH'],
      ['ciphertext', ENVELOPE.headerBytes, 'CRYPTO_TAG_MISMATCH'],
      ['tag', envelope.length - 1, 'CRYPTO_TAG_MISMATCH'],
    ];
    for (const [name, index, code] of cases) {
      expect(() => decryptEnvelope(flip(envelope, index), KEY, KEY_IDS.accounts), name).toThrowError(
        expect.objectContaining({ code }),
      );
    }
  });

  it('fails with the wrong key', () => {
    const { envelope } = make();
    expect(() =>
      decryptEnvelope(envelope, new Uint8Array(32).fill(6), KEY_IDS.accounts),
    ).toThrowError(expect.objectContaining({ code: 'CRYPTO_TAG_MISMATCH' }));
  });

  it('rejects a mismatched key ID before decrypting', () => {
    const { envelope } = make();
    expect(() => decryptEnvelope(envelope, KEY, KEY_IDS.groups)).toThrowError(
      expect.objectContaining({ code: 'CRYPTO_KEY_VERSION_UNSUPPORTED' }),
    );
  });

  it('rejects truncated input and bad key sizes', () => {
    const { envelope } = make();
    expect(() => decryptEnvelope(envelope.subarray(0, 10), KEY, KEY_IDS.accounts)).toThrowError(
      expect.objectContaining({ code: 'CRYPTO_FORMAT_UNSUPPORTED' }),
    );
    expect(() =>
      encryptEnvelope(PLAINTEXT, new Uint8Array(16), KEY_IDS.accounts, new FakeRandom()),
    ).toThrowError(expect.objectContaining({ code: 'CRYPTO_FORMAT_UNSUPPORTED' }));
  });

  it('uses a fresh IV per encryption', () => {
    const random = new FakeRandom();
    const a = encryptEnvelope(PLAINTEXT, KEY, KEY_IDS.accounts, random);
    const b = encryptEnvelope(PLAINTEXT, KEY, KEY_IDS.accounts, random);
    expect(a.subarray(ENVELOPE.ivOffset, ENVELOPE.ivOffset + ENVELOPE.ivBytes)).not.toEqual(
      b.subarray(ENVELOPE.ivOffset, ENVELOPE.ivOffset + ENVELOPE.ivBytes),
    );
    expect(decryptEnvelope(a, KEY, KEY_IDS.accounts)).toEqual(
      decryptEnvelope(b, KEY, KEY_IDS.accounts),
    );
  });
});
