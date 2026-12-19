import type { UpdateService } from '../../system/updater.js';
import type { HandleFn } from '../handler.js';

/** Update channels (plan Phase 33). */
export function registerUpdateChannels(
  handle: HandleFn,
  deps: { updates: UpdateService },
): void {
  handle('update:status', () => deps.updates.getStatus());
  handle('update:check', () => deps.updates.check());
  handle('update:install', () => deps.updates.install());
  handle('update:skipVersion', ({ version }) => deps.updates.skipVersion(version));
}
