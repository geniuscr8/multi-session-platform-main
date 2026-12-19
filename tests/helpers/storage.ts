import { RecoveryRegistry } from '../../src/main/accounts/recovery.js';
import { createLogger } from '../../src/main/system/logger.js';
import { createPaths } from '../../src/main/system/paths.js';
import { FakeClock, FakeFileSystem, FakeRandom } from './fakes.js';

/** Shared context for storage-layer unit/integration tests (Phase 3). */
export function makeStorageContext(base = '/data') {
  const fs = new FakeFileSystem();
  const clock = new FakeClock();
  const paths = createPaths(base);
  const logger = createLogger({
    fs,
    clock,
    logsDir: paths.logsDir,
    userDataDir: paths.dataDir,
    homeDir: '/home/user',
    includeDebug: true,
  });
  const recovery = new RecoveryRegistry();
  const random = new FakeRandom();
  return { fs, clock, paths, logger, recovery, random };
}

export type StorageContext = ReturnType<typeof makeStorageContext>;

/** Flush queued log writes, then read the concatenated log file. */
export async function readLog(ctx: StorageContext): Promise<string> {
  await ctx.logger.flush();
  return ctx.fs.files.get(`${ctx.paths.logsDir}/main.log`) ?? '';
}
