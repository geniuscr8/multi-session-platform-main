import { writeAtomicBytes } from '../accounts/atomicWrite.js';
import type { FileSystemPort, RandomSource } from '../platform/types.js';
import { decryptEnvelope, encryptEnvelope, type KeyId } from './encryption.js';

/**
 * Encrypted store file I/O (plan §7.5/§4.2): atomic replacement plus
 * `.bak.1`–`.bak.3` rotation before the new write commits.
 */
const BACKUPS = 3;

export interface EnvelopeDeps {
  fs: FileSystemPort;
  random: RandomSource;
}

const bakPath = (file: string, n: number): string => `${file}.bak.${n}`;

/** Read and authenticate; null when the file does not exist. */
export async function readEncrypted(
  file: string,
  keyId: KeyId,
  key: Uint8Array,
  deps: EnvelopeDeps,
): Promise<Uint8Array | null> {
  if (!(await deps.fs.exists(file))) return null;
  return decryptEnvelope(await deps.fs.readBytes(file), key, keyId);
}

/** Rotate backups, then atomically replace the primary with a new envelope. */
export async function writeEncrypted(
  file: string,
  keyId: KeyId,
  key: Uint8Array,
  plaintext: Uint8Array,
  deps: EnvelopeDeps,
): Promise<void> {
  const envelope = encryptEnvelope(plaintext, key, keyId, deps.random);

  await deps.fs.remove(bakPath(file, BACKUPS)).catch(() => undefined);
  for (let n = BACKUPS - 1; n >= 1; n -= 1) {
    if (await deps.fs.exists(bakPath(file, n))) {
      await deps.fs.rename(bakPath(file, n), bakPath(file, n + 1));
    }
  }
  if (await deps.fs.exists(file)) {
    await deps.fs.rename(file, bakPath(file, 1));
  }

  await writeAtomicBytes(deps.fs, file, envelope);
}
