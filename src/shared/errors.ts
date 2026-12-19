import type { ErrorCode } from './errorCodes.js';

/**
 * Typed application error carried across module boundaries.
 * The IPC layer (Phase 4) maps `code` to fixed user-facing messages.
 */
export class AppError extends Error {
  override readonly name = 'AppError';
  constructor(
    readonly code: ErrorCode,
    message?: string,
  ) {
    super(message ?? code);
  }
}
