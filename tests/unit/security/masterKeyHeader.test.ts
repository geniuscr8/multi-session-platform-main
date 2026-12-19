import { describe, expect, it } from 'vitest';
import {
  ARGON2ID_BASELINE,
  changePassword,
  createKeyHeader,
  parseKeyHeader,
  recoverInterruptedPasswordChange,
  serializeKeyHeader,
  unlockWithPassword,
  type KeyHeaderDeps,
} from '../../../src/main/security/masterKeyHeader.js';
import { deriveStoreKey } from '../../../src/main/security/keyHierarchy.js';
import { STORE_KEY_LABELS } from '../../../src/shared/constants.js';
import { FakeClock, FakeFileSystem, FakeKdf, FakeRandom } from '../../helpers/fakes.js';
import { createPaths } from '../../../src/main/system/paths.js';

const OLD = 'old-password-42';
const NEW = 'new-password-43';

function makeDeps() {
  const fs = new FakeFileSystem();
  const paths = createPaths('/data');
  const deps: KeyHeaderDeps = {
    fs,
    random: new FakeRandom(),
    kdf: new FakeKdf(),
    clock: new FakeClock(),
    paths,
  };
  return { fs, paths, deps };
}

async function setup(deps: KeyHeaderDeps, fs: FakeFileSystem, paths: ReturnType<typeof createPaths>) {
  const { header, ark } = await createKeyHeader(OLD, deps);
  await fs.writeText(paths.masterKeyHeaderFile, serializeKeyHeader(header));
  return { header, ark };
}

describe('master.keyhdr (plan §7.5)', () => {
  it('creates and unlocks; wrong password maps to LOCK_WRONG_PASSWORD', async () => {
    const { fs, paths, deps } = makeDeps();
    const { header, ark } = await setup(deps, fs, paths);
    expect(header.kdf.memoryKiB).toBe(ARGON2ID_BASELINE.memoryKiB);
    const unlocked = await unlockWithPassword(OLD, header, deps);
    expect(unlocked).toEqual(ark);
    await expect(unlockWithPassword('wrong-password-1', header, deps)).rejects.toMatchObject({
      code: 'LOCK_WRONG_PASSWORD',
    });
  });

  it('serializes without any plaintext key material', async () => {
    const { fs, paths, deps } = makeDeps();
    const { ark } = await setup(deps, fs, paths);
    const raw = fs.files.get(paths.masterKeyHeaderFile) as string;
    expect(raw).not.toContain(Buffer.from(ark).toString('base64'));
    expect(raw).not.toContain(Buffer.from(ark).toString('hex'));
    const parsed = parseKeyHeader(raw);
    expect(parsed.failureCount).toBe(0);
    expect(parsed.wrappedArk.ciphertext).not.toBe('');
  });

  it('rejects malformed and future-version headers', () => {
    expect(() => parseKeyHeader('nope')).toThrowError(expect.objectContaining({ code: 'STORE_CORRUPT' }));
    expect(() => parseKeyHeader('{"version":99}')).toThrowError(
      expect.objectContaining({ code: 'STORE_VERSION_UNSUPPORTED' }),
    );
  });

  it('changes password without changing the ARK or rewriting stores', async () => {
    const { fs, paths, deps } = makeDeps();
    const { header, ark } = await setup(deps, fs, paths);
    const next = await changePassword(OLD, NEW, header, deps);

    await expect(unlockWithPassword(OLD, next, deps)).rejects.toMatchObject({
      code: 'LOCK_WRONG_PASSWORD',
    });
    const unlocked = await unlockWithPassword(NEW, next, deps);
    expect(unlocked).toEqual(ark);
    // Derived store keys are unchanged because the ARK is unchanged.
    expect(deriveStoreKey(unlocked, STORE_KEY_LABELS.accounts)).toEqual(
      deriveStoreKey(ark, STORE_KEY_LABELS.accounts),
    );
    expect(fs.files.has(paths.masterKeyHeaderNewFile)).toBe(false);
    expect(fs.files.has(`${paths.transactionsDir}/password-change.json`)).toBe(false);
  });

  it('rejects a password change with the wrong old password and leaves files untouched', async () => {
    const { fs, paths, deps } = makeDeps();
    const { header } = await setup(deps, fs, paths);
    const before = fs.files.get(paths.masterKeyHeaderFile);
    await expect(changePassword('bad-old-password-1', NEW, header, deps)).rejects.toMatchObject({
      code: 'LOCK_WRONG_PASSWORD',
    });
    expect(fs.files.get(paths.masterKeyHeaderFile)).toBe(before);
    expect(fs.files.has(paths.masterKeyHeaderNewFile)).toBe(false);
  });

  it('rolls back an interrupted change (marker + .new present)', async () => {
    const { fs, paths, deps } = makeDeps();
    const { header } = await setup(deps, fs, paths);
    await fs.mkdir(paths.transactionsDir);
    await fs.writeText(`${paths.transactionsDir}/password-change.json`, '{}');
    await fs.writeText(paths.masterKeyHeaderNewFile, serializeKeyHeader(header));

    expect(await recoverInterruptedPasswordChange(deps)).toBe('rolled-back');
    expect(fs.files.has(paths.masterKeyHeaderNewFile)).toBe(false);
    const current = parseKeyHeader(fs.files.get(paths.masterKeyHeaderFile) as string);
    await expect(unlockWithPassword(OLD, current, deps)).resolves.toBeInstanceOf(Uint8Array);
  });

  it('completes an interrupted change after the commit rename', async () => {
    const { fs, paths, deps } = makeDeps();
    const { header } = await setup(deps, fs, paths);
    const next = await changePassword(OLD, NEW, header, deps);
    // simulate crash between rename and marker cleanup
    await fs.mkdir(paths.transactionsDir);
    await fs.writeText(`${paths.transactionsDir}/password-change.json`, '{}');

    expect(await recoverInterruptedPasswordChange(deps)).toBe('completed');
    const current = parseKeyHeader(fs.files.get(paths.masterKeyHeaderFile) as string);
    expect(current.wrappedArk).toEqual(next.wrappedArk);
    await expect(unlockWithPassword(NEW, current, deps)).resolves.toBeInstanceOf(Uint8Array);
  });

  it('reports none when no transaction is pending', async () => {
    const { deps } = makeDeps();
    expect(await recoverInterruptedPasswordChange(deps)).toBe('none');
  });
});
