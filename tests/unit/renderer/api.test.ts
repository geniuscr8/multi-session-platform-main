import { describe, expect, it } from 'vitest';
import { ApiError, unwrap } from '../../../src/renderer/dashboard/api.js';

describe('renderer API wrapper (plan Phase 5)', () => {
  it('returns data for an ok result', async () => {
    await expect(unwrap(Promise.resolve({ ok: true, data: 42 }))).resolves.toBe(42);
  });

  it('throws a typed ApiError for a failed result', async () => {
    const promise = unwrap(
      Promise.resolve({
        ok: false as const,
        error: {
          code: 'ACCOUNT_NOT_FOUND' as const,
          message: 'Account not found.',
          retryable: false,
        },
      }),
    );
    const error: unknown = await promise.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'ACCOUNT_NOT_FOUND', message: 'Account not found.' });
  });
});
