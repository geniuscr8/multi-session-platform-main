import { randomBytes } from 'node:crypto';
import type { RandomSource } from './types.js';

export function createRandomSource(): RandomSource {
  return {
    bytes: (count) => randomBytes(count),
  };
}
