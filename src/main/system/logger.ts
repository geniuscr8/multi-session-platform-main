import type { ClockPort, FileSystemPort } from '../platform/types.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogLine {
  at: string;
  level: LogLevel;
  scope: string;
  msg: string;
  ctx?: Record<string, string | number | boolean>;
}

export interface Logger {
  debug(scope: string, msg: string, ctx?: Record<string, string | number | boolean>): void;
  info(scope: string, msg: string, ctx?: Record<string, string | number | boolean>): void;
  warn(scope: string, msg: string, ctx?: Record<string, string | number | boolean>): void;
  error(scope: string, msg: string, ctx?: Record<string, string | number | boolean>): void;
  /** Wait for all queued writes to settle (tests/shutdown). */
  flush(): Promise<void>;
}

export interface LoggerOptions {
  fs: FileSystemPort;
  clock: ClockPort;
  logsDir: string;
  /** Replaced in messages with %APPDATA% (plan §7.11). */
  userDataDir: string;
  /** Replaced in messages with %USERPROFILE%. */
  homeDir: string;
  /** Stripped when false (production). */
  includeDebug: boolean;
  maxBytes?: number;
  keep?: number;
}

const MAX_MESSAGE = 500;

/** Sanitize paths only; callers must never pass secrets (plan §7.11). */
export function sanitizePaths(text: string, userDataDir: string, homeDir: string): string {
  let out = text;
  if (userDataDir.length > 0) out = out.split(userDataDir).join('%APPDATA%');
  if (homeDir.length > 0) out = out.split(homeDir).join('%USERPROFILE%');
  return out;
}

export function createLogger(options: LoggerOptions): Logger {
  const { fs, clock, logsDir } = options;
  const maxBytes = options.maxBytes ?? 5 * 1024 * 1024;
  const keep = options.keep ?? 3;
  const file = `${logsDir}/main.log`;
  let queue: Promise<void> = Promise.resolve();

  async function rotateIfNeeded(): Promise<void> {
    if (!(await fs.exists(file))) return;
    const size = await fs.fileSize(file);
    if (size < maxBytes) return;
    // main.log.3 is dropped, .2→.3, .1→.2, main.log→.1
    await fs.remove(`${file}.${keep}`).catch(() => undefined);
    for (let i = keep - 1; i >= 1; i -= 1) {
      if (await fs.exists(`${file}.${i}`)) {
        await fs.rename(`${file}.${i}`, `${file}.${i + 1}`);
      }
    }
    await fs.rename(file, `${file}.1`);
  }

  function write(line: LogLine): void {
    if (line.level === 'debug' && !options.includeDebug) return;
    const sanitized: LogLine = {
      at: line.at,
      level: line.level,
      scope: line.scope,
      msg: sanitizePaths(line.msg, options.userDataDir, options.homeDir).slice(0, MAX_MESSAGE),
      ...(line.ctx !== undefined
        ? {
            ctx: Object.fromEntries(
              Object.entries(line.ctx).map(([k, v]) => [
                k,
                typeof v === 'string'
                  ? sanitizePaths(v, options.userDataDir, options.homeDir).slice(0, MAX_MESSAGE)
                  : v,
              ]),
            ),
          }
        : {}),
    };
    queue = queue
      .then(async () => {
        await fs.mkdir(logsDir);
        await rotateIfNeeded();
        await fs.appendText(file, `${JSON.stringify(sanitized)}\n`);
      })
      .catch(() => undefined);
  }

  const log =
    (level: LogLevel) =>
    (scope: string, msg: string, ctx?: Record<string, string | number | boolean>): void => {
      write({ at: clock.nowIso(), level, scope, msg, ...(ctx !== undefined ? { ctx } : {}) });
    };

  return {
    debug: log('debug'),
    info: log('info'),
    warn: log('warn'),
    error: log('error'),
    flush: () => queue,
  };
}
