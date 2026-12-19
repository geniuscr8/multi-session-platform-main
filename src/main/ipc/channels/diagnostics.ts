import type { DiagnosticsService } from '../../features/diagnostics.js';
import type { HandleFn } from '../handler.js';

/** Diagnostics snapshot channel (plan Phase 29). */
export function registerDiagnosticsChannels(
  handle: HandleFn,
  deps: { diagnostics: DiagnosticsService },
): void {
  handle('diagnostics:snapshot', () => deps.diagnostics.getSnapshot());
}
