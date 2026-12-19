import { join } from 'node:path';
import type { Account, Config } from '../../shared/types.js';
import type { ClockPort, FileSystemPort } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';

/**
 * Favicon fetching (plan Phase 10, SEC-10): on first open only, from the
 * account's own origin only, image content only, capped at 256 KB.
 * Stored under the opaque partition key; served via app://favicons/.
 */
export const FAVICON_MAX_BYTES = 256 * 1024;
export const FAVICON_REFRESH_MS = 7 * 24 * 60 * 60 * 1000;
export const FAVICON_EXTENSIONS = ['png', 'jpg', 'gif', 'webp', 'svg', 'ico'] as const;

const CONTENT_TYPE_EXT: Record<string, (typeof FAVICON_EXTENSIONS)[number]> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
};

export type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal },
) => Promise<{
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

export interface FaviconDeps {
  fs: FileSystemPort;
  clock: ClockPort;
  logger: Logger;
  paths: AppPaths;
  getConfig: () => Promise<Pick<Config, 'faviconsEnabled'>>;
  fetchFn?: FetchLike;
}

export class FaviconService {
  constructor(private readonly deps: FaviconDeps) {}

  faviconPath(partitionKey: string, ext: string): string {
    return join(this.deps.paths.faviconsDir, `${partitionKey}.${ext}`);
  }

  /** Find any existing favicon file for a partition key. */
  async findExisting(partitionKey: string): Promise<string | null> {
    for (const ext of FAVICON_EXTENSIONS) {
      const path = this.faviconPath(partitionKey, ext);
      if (await this.deps.fs.exists(path)) return path;
    }
    return null;
  }

  /**
   * Fetch (or refresh) the favicon for an account. Called on first open
   * only. All failures are logged at debug level and swallowed.
   */
  async fetchForAccount(account: Account): Promise<void> {
    const { fs, clock, logger, paths } = this.deps;
    try {
      const config = await this.deps.getConfig();
      if (!config.faviconsEnabled) return;

      const existing = await this.findExisting(account.partitionKey);
      if (existing !== null) {
        const info = await fs.stat(existing);
        if (clock.now().getTime() - info.mtimeMs < FAVICON_REFRESH_MS) return;
      }

      let origin: string;
      try {
        origin = new URL(account.url).origin;
      } catch {
        return;
      }
      const fetchFn = this.deps.fetchFn ?? fetch;
      const response = await fetchFn(`${origin}/favicon.ico`, {
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) return;

      const contentType = (response.headers.get('content-type') ?? '')
        .split(';')[0]
        ?.trim()
        .toLowerCase() ?? '';
      const ext = CONTENT_TYPE_EXT[contentType];
      if (ext === undefined) return;

      const buffer = new Uint8Array(await response.arrayBuffer());
      if (buffer.length === 0 || buffer.length > FAVICON_MAX_BYTES) return;

      await fs.mkdir(paths.faviconsDir);
      await fs.writeBytes(this.faviconPath(account.partitionKey, ext), buffer);
    } catch (error) {
      logger.debug('favicon.fetch', 'favicon fetch failed', {
        message: error instanceof Error ? error.message : 'unknown',
      });
    }
  }
}

export function faviconContentType(ext: string): string {
  switch (ext) {
    case 'png':
      return 'image/png';
    case 'jpg':
      return 'image/jpeg';
    case 'gif':
      return 'image/gif';
    case 'webp':
      return 'image/webp';
    case 'svg':
      return 'image/svg+xml';
    default:
      return 'image/x-icon';
  }
}
