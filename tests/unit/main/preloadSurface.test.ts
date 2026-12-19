import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CHANNELS } from '../../../src/shared/ipc-contract.js';

/**
 * Source-level preload surface checks that run without launching Electron.
 * The full runtime version lives in tests/e2e/smoke.e2e.ts (desktop only).
 */
describe('preload surface (source check)', () => {
  const preloadSrc = readFileSync(resolve(__dirname, '../../../src/preload/index.ts'), 'utf8');

  it('exposes window.api via contextBridge only', () => {
    expect(preloadSrc).toContain('exposeInMainWorld');
    expect(preloadSrc).toContain("'api'");
  });

  it('never exposes ipcRenderer itself', () => {
    expect(preloadSrc).not.toMatch(/exposeInMainWorld\(['"]ipcRenderer['"]/);
  });

  it('uses the contract channel id', () => {
    expect(CHANNELS.app.getVersion).toBe('app:getVersion');
    expect(preloadSrc).toContain('CHANNELS.app.getVersion');
  });
});
