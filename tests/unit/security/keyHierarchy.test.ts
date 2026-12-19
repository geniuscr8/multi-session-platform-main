import { describe, expect, it } from 'vitest';
import {
  ARK_BYTES,
  deriveStoreKey,
  generateArk,
  unwrapArk,
  wrapArk,
  zeroize,
} from '../../../src/main/security/keyHierarchy.js';
import { STORE_KEY_LABELS } from '../../../src/shared/constants.js';
import { FakeRandom } from '../../helpers/fakes.js';

const KEK = new Uint8Array(32).fill(7);

describe('key hierarchy (plan §7.5)', () => {
  it('generates a 32-byte ARK', () => {
    expect(generateArk(new FakeRandom())).toHaveLength(ARK_BYTES);
  });

  it('round-trips the ARK through wrap/unwrap', () => {
    const random = new FakeRandom();
    const ark = generateArk(random);
    const wrapped = wrapArk(ark, KEK, random);
    expect(wrapped.version).toBe(1);
    expect(wrapped.nonce).not.toBe('');
    expect(unwrapArk(wrapped, KEK)).toEqual(ark);
  });

  it('fails unwrap with the wrong KEK (the only password check)', () => {
    const random = new FakeRandom();
    const wrapped = wrapArk(generateArk(random), KEK, random);
    expect(() => unwrapArk(wrapped, new Uint8Array(32).fill(8))).toThrowError(
      expect.objectContaining({ code: 'CRYPTO_KEY_UNWRAP_FAILED' }),
    );
  });

  it('detects a tampered tag or ciphertext', () => {
    const random = new FakeRandom();
    const wrapped = wrapArk(generateArk(random), KEK, random);
    const flip = (b64: string): string => {
      const bytes = Buffer.from(b64, 'base64');
      bytes[0] = (bytes[0] ?? 0) ^ 0xff;
      return bytes.toString('base64');
    };
    expect(() => unwrapArk({ ...wrapped, tag: flip(wrapped.tag) }, KEK)).toThrowError(
      expect.objectContaining({ code: 'CRYPTO_KEY_UNWRAP_FAILED' }),
    );
    expect(() => unwrapArk({ ...wrapped, ciphertext: flip(wrapped.ciphertext) }, KEK)).toThrowError(
      expect.objectContaining({ code: 'CRYPTO_KEY_UNWRAP_FAILED' }),
    );
  });

  it('rejects unknown key versions', () => {
    const random = new FakeRandom();
    const wrapped = wrapArk(generateArk(random), KEK, random);
    expect(() =>
      unwrapArk({ ...wrapped, version: 2 as unknown as 1 }, KEK),
    ).toThrowError(expect.objectContaining({ code: 'CRYPTO_KEY_VERSION_UNSUPPORTED' }));
  });

  it('derives stable, domain-separated store keys', () => {
    const ark = generateArk(new FakeRandom());
    const accounts1 = deriveStoreKey(ark, STORE_KEY_LABELS.accounts);
    const accounts2 = deriveStoreKey(ark, STORE_KEY_LABELS.accounts);
    const groups = deriveStoreKey(ark, STORE_KEY_LABELS.groups);
    expect(accounts1).toEqual(accounts2);
    expect(accounts1).not.toEqual(groups);
    expect(accounts1).toHaveLength(32);
  });

  it('zeroizes key material', () => {
    const key = new Uint8Array(32).fill(9);
    zeroize(key);
    expect([...key].every((b) => b === 0)).toBe(true);
  });
});
