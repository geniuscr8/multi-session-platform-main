import { describe, expect, it } from 'vitest';
import { createArgon2idKdf } from '../../../src/main/security/argon2kdf.js';
import {
  createKeyHeader,
  unlockWithPassword,
} from '../../../src/main/security/masterKeyHeader.js';
import { FakeClock, FakeFileSystem, FakeRandom } from '../../helpers/fakes.js';
import { createPaths } from '../../../src/main/system/paths.js';

const SALT = new Uint8Array(16).fill(3);
const SMALL = { memoryKiB: 1024, iterations: 3, parallelism: 1, outputBytes: 32 };

describe('Argon2id KDF via hash-wasm (plan D-03)', () => {
  const kdf = createArgon2idKdf();

  it('derives a deterministic 32-byte key', async () => {
    const a = await kdf.derive('correct-horse-42', SALT, SMALL);
    const b = await kdf.derive('correct-horse-42', SALT, SMALL);
    expect(a).toHaveLength(32);
    expect(a).toEqual(b);
  });

  it('separates keys by password and salt', async () => {
    const base = await kdf.derive('correct-horse-42', SALT, SMALL);
    const otherPw = await kdf.derive('correct-horse-43', SALT, SMALL);
    const otherSalt = await kdf.derive('correct-horse-42', new Uint8Array(16).fill(4), SMALL);
    expect(otherPw).not.toEqual(base);
    expect(otherSalt).not.toEqual(base);
  });

  it('round-trips a key header at the production baseline parameters', async () => {
    const deps = {
      fs: new FakeFileSystem(),
      random: new FakeRandom(),
      kdf,
      clock: new FakeClock(),
      paths: createPaths('/data'),
    };
    const { header, ark } = await createKeyHeader('a-real-password-9', deps);
    const unlocked = await unlockWithPassword('a-real-password-9', header, deps);
    expect(unlocked).toEqual(ark);
    await expect(unlockWithPassword('wrong-password-9', header, deps)).rejects.toMatchObject({
      code: 'LOCK_WRONG_PASSWORD',
    });
  }, 60_000);
});
