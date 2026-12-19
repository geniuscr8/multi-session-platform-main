import { describe, expect, it } from 'vitest';
import { readEncrypted, writeEncrypted } from '../../../src/main/security/envelope.js';
import { KEY_IDS } from '../../../src/main/security/encryption.js';
import { FakeFileSystem, FakeRandom } from '../../helpers/fakes.js';

const KEY = new Uint8Array(32).fill(3);
const FILE = '/data/accounts.enc';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

function make() {
  const fs = new FakeFileSystem();
  const random = new FakeRandom();
  return { fs, deps: { fs, random } };
}

describe('encrypted envelope I/O (plan §7.5/§4.2)', () => {
  it('round-trips a payload', async () => {
    const { deps } = make();
    await writeEncrypted(FILE, KEY_IDS.accounts, KEY, encoder.encode('{"a":1}'), deps);
    const read = await readEncrypted(FILE, KEY_IDS.accounts, KEY, deps);
    expect(read).not.toBeNull();
    expect(decoder.decode(read as Uint8Array)).toBe('{"a":1}');
  });

  it('returns null when the file is missing', async () => {
    const { deps } = make();
    expect(await readEncrypted(FILE, KEY_IDS.accounts, KEY, deps)).toBeNull();
  });

  it('rotates .bak.1 through .bak.3 before the new commit', async () => {
    const { fs, deps } = make();
    for (const payload of ['a', 'b', 'c', 'd']) {
      await writeEncrypted(FILE, KEY_IDS.accounts, KEY, encoder.encode(payload), deps);
    }
    const readPayload = async (path: string): Promise<string> => {
      const bytes = await readEncrypted(path, KEY_IDS.accounts, KEY, deps);
      return decoder.decode(bytes as Uint8Array);
    };
    expect(await readPayload(FILE)).toBe('d');
    expect(await readPayload(`${FILE}.bak.1`)).toBe('c');
    expect(await readPayload(`${FILE}.bak.2`)).toBe('b');
    expect(await readPayload(`${FILE}.bak.3`)).toBe('a');
    expect(fs.bytes.has(`${FILE}.bak.4`)).toBe(false);
  });

  it('fails on the wrong key or a tampered file', async () => {
    const { fs, deps } = make();
    await writeEncrypted(FILE, KEY_IDS.accounts, KEY, encoder.encode('x'), deps);
    await expect(
      readEncrypted(FILE, KEY_IDS.accounts, new Uint8Array(32).fill(4), deps),
    ).rejects.toMatchObject({ code: 'CRYPTO_TAG_MISMATCH' });

    const bytes = fs.bytes.get(FILE) as Uint8Array;
    const tampered = bytes.slice();
    tampered[tampered.length - 1] = (tampered[tampered.length - 1] ?? 0) ^ 0xff;
    await fs.writeBytes(FILE, tampered);
    await expect(readEncrypted(FILE, KEY_IDS.accounts, KEY, deps)).rejects.toMatchObject({
      code: 'CRYPTO_TAG_MISMATCH',
    });
  });

  it('rejects reading under a different store key ID', async () => {
    const { deps } = make();
    await writeEncrypted(FILE, KEY_IDS.accounts, KEY, encoder.encode('x'), deps);
    await expect(readEncrypted(FILE, KEY_IDS.groups, KEY, deps)).rejects.toMatchObject({
      code: 'CRYPTO_KEY_VERSION_UNSUPPORTED',
    });
  });
});
