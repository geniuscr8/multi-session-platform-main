import type { ClockPort, FileSystemPort } from '../platform/types.js';
import { AppError } from '../../shared/errors.js';

/**
 * Migration runner (plan §4.2/§7.0.3). Every migration has an `up` and a
 * `down`. Before running, the current file is copied to `<file>.bak.<ts>`.
 * Unknown future versions are rejected, never guessed at.
 */
export interface Migration<T> {
  from: number;
  to: number;
  description: string;
  up(input: T): T;
  down(input: T): T;
}

export interface MigrationDeps {
  fs: FileSystemPort;
  clock: ClockPort;
  /** Path of the store file being migrated. */
  path: string;
}

export interface MigrationResult<T> {
  value: T;
  from: number;
  to: number;
  applied: string[];
}

function timestampForFilename(iso: string): string {
  return iso.replace(/[:.]/g, '-');
}

export async function runMigrations<T>(
  storeName: string,
  input: T,
  from: number,
  to: number,
  migrations: ReadonlyArray<Migration<T>>,
  deps: MigrationDeps,
): Promise<MigrationResult<T>> {
  if (from === to) return { value: input, from, to, applied: [] };
  if (from > to) {
    throw new AppError(
      'STORE_VERSION_UNSUPPORTED',
      `${storeName}: stored version ${from} is newer than supported ${to}`,
    );
  }

  const chain: Migration<T>[] = [];
  let current = from;
  while (current < to) {
    const step = migrations.find((m) => m.from === current);
    if (step === undefined) {
      throw new AppError(
        'STORE_MIGRATION_FAILED',
        `${storeName}: no migration from version ${current}`,
      );
    }
    chain.push(step);
    current = step.to;
  }

  // Preserve the pre-migration bytes before touching anything.
  if (await deps.fs.exists(deps.path)) {
    const original = await deps.fs.readText(deps.path);
    await deps.fs.writeText(
      `${deps.path}.bak.${timestampForFilename(deps.clock.nowIso())}`,
      original,
    );
  }

  let value = input;
  const applied: string[] = [];
  const completed: Migration<T>[] = [];
  try {
    for (const step of chain) {
      value = step.up(value);
      completed.push(step);
      applied.push(`${step.from}->${step.to} (${step.description})`);
    }
    return { value, from, to, applied };
  } catch (error) {
    // Roll back in reverse order; report failure regardless.
    let rolledBack = value;
    for (const step of [...completed].reverse()) {
      try {
        rolledBack = step.down(rolledBack);
      } catch {
        // best effort; the .bak copy is the final safety net
      }
    }
    throw new AppError(
      'STORE_MIGRATION_FAILED',
      `${storeName}: migration failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
