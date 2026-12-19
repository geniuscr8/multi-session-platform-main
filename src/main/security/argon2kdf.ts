import { argon2id } from 'hash-wasm';
import { AppError } from '../../shared/errors.js';
import type { KdfPort } from './masterKeyHeader.js';

/**
 * Argon2id KDF via hash-wasm (plan D-03): pure WebAssembly, no native
 * rebuild on clean machines. Any failure is fatal — there is no fallback
 * to a weaker hash.
 */
export function createArgon2idKdf(): KdfPort {
  return {
    async derive(password, salt, params) {
      try {
        const out = await argon2id({
          password,
          salt,
          iterations: params.iterations,
          parallelism: params.parallelism,
          memorySize: params.memoryKiB,
          hashLength: params.outputBytes,
          outputType: 'binary',
        });
        if (out.length !== params.outputBytes) throw new Error('unexpected KDF output length');
        return out;
      } catch (error) {
        if (error instanceof AppError) throw error;
        throw new AppError('CRYPTO_KDF_FAILED', String(error));
      }
    },
  };
}
