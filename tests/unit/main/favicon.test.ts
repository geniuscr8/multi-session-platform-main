import { describe, expect, it } from 'vitest';
import {
  FAVICON_MAX_BYTES,
  FaviconService,
  type FetchLike,
} from '../../../src/main/features/favicon.js';
import type { Account } from '../../../src/shared/types.js';
import { makeStorageContext } from '../../helpers/storage.js';

const ACCOUNT: Account = {
  id: 'a',
  partitionKey: 'a'.repeat(32),
  label: 'A',
  url: 'https://site.example/path/page',
  group: null,
  tags: [],
  notes: null,
  pinned: false,
  sortOrder: 0,
  userAgent: null,
  adblockEnabled: false,
  healthCheckExempt: false,
  email: null,
  windowState: null,
  healthStatus: 'unknown',
  lastVerifiedAt: null,
  lastOpenedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  schemaVersion: 1,
};

function response(
  body: Uint8Array,
  contentType: string,
  ok = true,
): Awaited<ReturnType<FetchLike>> {
  return {
    ok,
    status: ok ? 200 : 404,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    arrayBuffer: () => Promise.resolve(body.buffer as ArrayBuffer),
  };
}

function make(fetchFn: FetchLike, enabled = true) {
  const ctx = makeStorageContext();
  ctx.fs.clockNow = ctx.clock.now().getTime();
  const service = new FaviconService({
    fs: ctx.fs,
    clock: ctx.clock,
    logger: ctx.logger,
    paths: ctx.paths,
    getConfig: () => Promise.resolve({ faviconsEnabled: enabled }),
    fetchFn,
  });
  return { ctx, service };
}

describe('favicon service (plan Phase 10, SEC-10)', () => {
  it('fetches only the account origin /favicon.ico and stores under the partition key', async () => {
    const urls: string[] = [];
    const { ctx, service } = make((url) => {
      urls.push(url);
      return Promise.resolve(response(new Uint8Array([1, 2, 3]), 'image/png'));
    });
    await service.fetchForAccount(ACCOUNT);
    expect(urls).toEqual(['https://site.example/favicon.ico']);
    const path = service.faviconPath(ACCOUNT.partitionKey, 'png');
    expect(ctx.fs.bytes.get(path)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('does nothing when favicons are disabled', async () => {
    let calls = 0;
    const { service } = make(() => {
      calls += 1;
      return Promise.resolve(response(new Uint8Array([1]), 'image/png'));
    }, false);
    await service.fetchForAccount(ACCOUNT);
    expect(calls).toBe(0);
  });

  it('skips a fresh cached favicon', async () => {
    let calls = 0;
    const { ctx, service } = make(() => {
      calls += 1;
      return Promise.resolve(response(new Uint8Array([9]), 'image/png'));
    });
    await service.fetchForAccount(ACCOUNT);
    await service.fetchForAccount(ACCOUNT);
    expect(calls).toBe(1);
    expect(ctx.fs.bytes.has(service.faviconPath(ACCOUNT.partitionKey, 'png'))).toBe(true);
  });

  it('rejects non-image and oversized responses', async () => {
    const html = make(() => Promise.resolve(response(new TextEncoder().encode('<html/>'), 'text/html')));
    await html.service.fetchForAccount(ACCOUNT);
    expect(await html.service.findExisting(ACCOUNT.partitionKey)).toBeNull();

    const big = make(() =>
      Promise.resolve(response(new Uint8Array(FAVICON_MAX_BYTES + 1), 'image/png')),
    );
    await big.service.fetchForAccount(ACCOUNT);
    expect(await big.service.findExisting(ACCOUNT.partitionKey)).toBeNull();
  });

  it('swallows fetch failures', async () => {
    const { service } = make(() => Promise.reject(new Error('network down')));
    await expect(service.fetchForAccount(ACCOUNT)).resolves.toBeUndefined();
    expect(await service.findExisting(ACCOUNT.partitionKey)).toBeNull();
  });
});
