import { join } from 'node:path';
import type { Account, Config } from '../../shared/types.js';
import type { ClockPort, FileSystemPort } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import { derivePartition } from '../sessions/partitions.js';

/**
 * Optional ad/tracker blocking (plan Phase 23): off by default, applied
 * per account partition only when both the global and per-account
 * toggles are on. Lists are cached under adblock/ and refreshed weekly;
 * the dashboard is never blocked.
 */
export interface AdblockEngineLike {
  enableInSession(session: unknown): void;
}

export const ADBLOCK_LIST_URLS = [
  'https://easylist.to/easylist/easylist.txt',
  'https://easylist.to/easylist/easyprivacy.txt',
] as const;

const LIST_FILES = ['easylist.txt', 'easyprivacy.txt'] as const;
const REFRESH_MS = 7 * 24 * 60 * 60 * 1000;

export type FetchTextLike = (url: string) => Promise<string>;

export interface AdblockDeps {
  fs: FileSystemPort;
  clock: ClockPort;
  logger: Logger;
  paths: AppPaths;
  getConfig: () => Promise<Pick<Config, 'adblockGlobalEnabled'>>;
  getSession: (partition: string) => unknown;
  createEngine: (listsText: string[]) => Promise<AdblockEngineLike>;
  fetchText?: FetchTextLike;
}

export interface AdblockStatus {
  listsCached: boolean;
  lastRefreshMs: number | null;
}

export class AdblockService {
  private engine: Promise<AdblockEngineLike> | null = null;
  private lastRefreshMs: number | null = null;

  constructor(private readonly deps: AdblockDeps) {}

  private async loadList(file: string, url: string): Promise<string | null> {
    const { fs, clock, logger, paths } = this.deps;
    const path = join(paths.adblockDir, file);
    const exists = await fs.exists(path);
    if (exists) {
      const info = await fs.stat(path).catch(() => null);
      if (info !== null && clock.now().getTime() - info.mtimeMs < REFRESH_MS) {
        return fs.readText(path).catch(() => null);
      }
    }
    try {
      const fetchText = this.deps.fetchText ?? defaultFetchText;
      const text = await fetchText(url);
      if (text.length === 0) return exists ? fs.readText(path).catch(() => null) : null;
      await fs.mkdir(paths.adblockDir);
      await fs.writeText(path, text);
      this.lastRefreshMs = clock.now().getTime();
      return text;
    } catch (error) {
      logger.debug('adblock.list', 'list refresh failed; using cache', {
        message: error instanceof Error ? error.message : 'unknown',
      });
      return exists ? fs.readText(path).catch(() => null) : null;
    }
  }

  private async ensureEngine(): Promise<AdblockEngineLike> {
    if (this.engine !== null) return this.engine;
    this.engine = (async () => {
      const texts: string[] = [];
      for (const [index, file] of LIST_FILES.entries()) {
        const url = ADBLOCK_LIST_URLS[index] as string;
        const text = await this.loadList(file, url);
        if (text !== null && text.length > 0) texts.push(text);
      }
      if (texts.length === 0) throw new Error('no adblock lists available');
      return this.deps.createEngine(texts);
    })();
    try {
      return await this.engine;
    } catch (error) {
      this.engine = null;
      throw error;
    }
  }

  /** Enable blocking for one account partition when both toggles are on. */
  async applyToAccount(account: Account): Promise<boolean> {
    try {
      const config = await this.deps.getConfig();
      if (!config.adblockGlobalEnabled || !account.adblockEnabled) return false;
      const engine = await this.ensureEngine();
      const partition = derivePartition(account.partitionKey);
      engine.enableInSession(this.deps.getSession(partition));
      return true;
    } catch (error) {
      this.deps.logger.warn('adblock.apply', 'could not enable blocking', {
        message: error instanceof Error ? error.message : 'unknown',
      });
      return false;
    }
  }

  async getStatus(): Promise<AdblockStatus> {
    const { fs, paths } = this.deps;
    let cached = false;
    for (const file of LIST_FILES) {
      if (await fs.exists(join(paths.adblockDir, file))) cached = true;
    }
    return { listsCached: cached, lastRefreshMs: this.lastRefreshMs };
  }
}

async function defaultFetchText(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}
