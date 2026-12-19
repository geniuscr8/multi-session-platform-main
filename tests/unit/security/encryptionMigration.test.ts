import { describe, expect, it } from 'vitest';
import { migratePlaintextToEncrypted } from '../../../src/main/migrations/encryptionMigration.js';
import { KEY_IDS } from '../../../src/main/security/encryption.js';
import { readEncrypted } from '../../../src/main/security/envelope.js';
import { FakeFileSystem, FakeRandom } from '../../helpers/fakes.js';

const KEY = new Uint8Array(32).fill(9);
const PLAIN = '/data/accounts.json';
const ENC = '/data/accounts.enc';
const VALID = '{"accounts":[]}';

function make() {
  const fs = new FakeFileSystem();
  const random = new FakeRandom();
  return {
    fs,
    options: {
      fs,
      random,
      plaintextFile: PLAIN,
      encryptedFile: ENC,
      keyId: KEY_IDS.accounts,
      key: KEY,
      validate: (text: string) => {
        JSON.parse(text) as unknown;
      },
    },
  };
}

describe('plaintext to encrypted migration (plan Phase 17)', () => {
  it('migrates, verifies, and deletes the plaintext', async () => {
    const { fs, options } = make();
    await fs.writeText(PLAIN, VALID);
    expect(await migratePlaintextToEncrypted(options)).toBe('migrated');
    expect(fs.files.has(PLAIN)).toBe(false);
    const bytes = await readEncrypted(ENC, KEY_IDS.accounts, KEY, {
      fs,
      random: new FakeRandom(),
    });
    expect(new TextDecoder().decode(bytes as Uint8Array)).toBe(VALID);
  });

  it('is idempotent: rerun reports already-migrated', async () => {
    const { fs, options } = make();
    await fs.writeText(PLAIN, VALID);
    await migratePlaintextToEncrypted(options);
    expect(await migratePlaintextToEncrypted(options)).toBe('already-migrated');
  });

  it('deletes matching leftover plaintext when both exist', async () => {
    const { fs, options } = make();
    await fs.writeText(PLAIN, VALID);
    await migratePlaintextToEncrypted(options);
    await fs.writeText(PLAIN, VALID); // crash leftovers
    expect(await migratePlaintextToEncrypted(options)).toBe('already-migrated');
    expect(fs.files.has(PLAIN)).toBe(false);
  });

  it('refuses to delete plaintext when the two copies differ', async () => {
    const { fs, options } = make();
    await fs.writeText(PLAIN, VALID);
    await migratePlaintextToEncrypted(options);
    await fs.writeText(PLAIN, '{"accounts":[{"other":true}]}');
    await expect(migratePlaintextToEncrypted(options)).rejects.toMatchObject({
      code: 'STORE_CORRUPT',
    });
    expect(fs.files.has(PLAIN)).toBe(true);
  });

  it('does not migrate invalid plaintext', async () => {
    const { fs, options } = make();
    await fs.writeText(PLAIN, 'not json');
    await expect(migratePlaintextToEncrypted(options)).rejects.toThrow();
    expect(fs.files.has(PLAIN)).toBe(true);
    expect(fs.bytes.has(ENC)).toBe(false);
  });

  it('reports nothing when neither file exists', async () => {
    const { options } = make();
    expect(await migratePlaintextToEncrypted(options)).toBe('nothing');
  });
});
