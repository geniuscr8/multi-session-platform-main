import { describe, expect, it } from 'vitest';
import { writeAtomic } from '../../../src/main/accounts/atomicWrite.js';
import type { FileSystemPort } from '../../../src/main/platform/types.js';
import { FakeFileSystem } from '../../helpers/fakes.js';

function busyError(): Error {
  return Object.assign(new Error('resource busy'), { code: 'EBUSY' });
}

class FlakyFileSystem extends FakeFileSystem {
  failures: number;
  constructor(failures = 1) {
    super();
    this.failures = failures;
  }
  override writeText(path: string, data: string): Promise<void> {
    if (this.failures > 0) {
      this.failures -= 1;
      return Promise.reject(busyError());
    }
    return super.writeText(path, data);
  }
}

class FailingFileSystem extends FakeFileSystem {
  attempts = 0;
  override writeText(): Promise<void> {
    this.attempts += 1;
    return Promise.reject(new Error('disk full'));
  }
}

describe('writeAtomic (plan §4.2)', () => {
  it('writes via .tmp then rename and leaves no temp file', async () => {
    const fs = new FakeFileSystem();
    await writeAtomic(fs, '/data/a.json', 'hello');
    expect(fs.files.get('/data/a.json')).toBe('hello');
    expect(fs.files.has('/data/a.json.tmp')).toBe(false);
  });

  it('retries once after a busy lock, then succeeds', async () => {
    const fs = new FlakyFileSystem(1);
    const sleeps: number[] = [];
    await writeAtomic(fs, '/data/b.json', 'ok', {
      retryDelayMs: 200,
      sleep: (ms) => {
        sleeps.push(ms);
        return Promise.resolve();
      },
    });
    expect(fs.files.get('/data/b.json')).toBe('ok');
    expect(sleeps).toEqual([200]);
  });

  it('gives up after one retry and removes the temp file', async () => {
    const fs = new FlakyFileSystem(Number.POSITIVE_INFINITY);
    await expect(
      writeAtomic(fs, '/data/c.json', 'x', { sleep: () => Promise.resolve() }),
    ).rejects.toMatchObject({ code: 'EBUSY' });
    expect(fs.files.has('/data/c.json.tmp')).toBe(false);
  });

  it('does not retry non-lock errors', async () => {
    const fs = new FailingFileSystem() as FakeFileSystem & FileSystemPort;
    await expect(writeAtomic(fs, '/data/d.json', 'x')).rejects.toThrow('disk full');
    expect((fs as FailingFileSystem).attempts).toBe(1);
  });
});
