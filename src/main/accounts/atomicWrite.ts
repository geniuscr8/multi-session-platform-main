import type { FileSystemPort } from '../platform/types.js';

/**
 * Atomic file replacement (plan §4.2):
 * write `<file>.tmp` in the same directory → flush the file → rename over
 * the target. Never overwrites in place. One retry after a delay on
 * EBUSY/EPERM (antivirus/indexer locks).
 */
export interface AtomicWriteOptions {
  retryDelayMs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export function isBusyError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const code = (error as { code?: unknown }).code;
  return code === 'EBUSY' || code === 'EPERM';
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export async function writeAtomic(
  fs: FileSystemPort,
  path: string,
  data: string,
  options: AtomicWriteOptions = {},
): Promise<void> {
  const tmp = `${path}.tmp`;
  const retryDelayMs = options.retryDelayMs ?? 200;
  const sleep = options.sleep ?? defaultSleep;

  for (let attempt = 0; ; attempt += 1) {
    try {
      await fs.writeText(tmp, data);
      await fs.syncFile(tmp);
      await fs.rename(tmp, path);
      return;
    } catch (error) {
      await fs.remove(tmp).catch(() => undefined);
      if (attempt === 0 && isBusyError(error)) {
        await sleep(retryDelayMs);
        continue;
      }
      throw error;
    }
  }
}

/** Binary variant for encrypted envelopes (same atomicity guarantees). */
export async function writeAtomicBytes(
  fs: FileSystemPort,
  path: string,
  data: Uint8Array,
  options: AtomicWriteOptions = {},
): Promise<void> {
  const tmp = `${path}.tmp`;
  const retryDelayMs = options.retryDelayMs ?? 200;
  const sleep = options.sleep ?? defaultSleep;

  for (let attempt = 0; ; attempt += 1) {
    try {
      await fs.writeBytes(tmp, data);
      await fs.syncFile(tmp);
      await fs.rename(tmp, path);
      return;
    } catch (error) {
      await fs.remove(tmp).catch(() => undefined);
      if (attempt === 0 && isBusyError(error)) {
        await sleep(retryDelayMs);
        continue;
      }
      throw error;
    }
  }
}
