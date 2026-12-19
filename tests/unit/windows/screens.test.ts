import { describe, expect, it } from 'vitest';
import { createLockWindow, createSetupWindow } from '../../../src/main/windows/screens.js';
import { FakeFileSystem, FakeWindowFactory } from '../../helpers/fakes.js';
import { createLogger } from '../../../src/main/system/logger.js';
import { FakeClock } from '../../helpers/fakes.js';
import type { ShellPort } from '../../../src/main/platform/types.js';

function deps(windowFactory: FakeWindowFactory, devUrl?: string) {
  const fs = new FakeFileSystem();
  const clock = new FakeClock();
  const logger = createLogger({ fs, clock, logsDir: '/d/logs', userDataDir: '/d', homeDir: '/h', includeDebug: true });
  const shell: ShellPort = { openExternal: () => Promise.resolve(), openPath: () => Promise.resolve() };
  return {
    windowFactory,
    preloadPath: '/app/preload/index.js',
    loadFile: '/app/renderer/setup/index.html',
    ...(devUrl !== undefined ? { devUrl } : {}),
    logger,
    shell,
  };
}

describe('setup/lock screen windows (plan Phase 16)', () => {
  it('setup window loads the setup file with preload and no partition', () => {
    const factory = new FakeWindowFactory();
    createSetupWindow(deps(factory));
    const created = factory.created[0];
    expect(created?.options.preloadPath).toBe('/app/preload/index.js');
    expect(created?.options.partition).toBeUndefined();
    expect(created?.options.title).toContain('Set up');
    expect(created?.loadedFile).toBe('/app/renderer/setup/index.html');
  });

  it('lock window prefers the dev URL when provided', () => {
    const factory = new FakeWindowFactory();
    createLockWindow({ ...deps(factory, 'http://localhost:5173/lock/index.html'), loadFile: '/x/lock/index.html' });
    expect(factory.created[0]?.loadedUrl).toBe('http://localhost:5173/lock/index.html');
  });
});
