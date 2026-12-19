import type { IntegrityService } from '../../backup/integrity.js';
import type { HandleFn } from '../handler.js';

/** Integrity channels (plan Phase 28). */
export function registerIntegrityChannels(
  handle: HandleFn,
  deps: { integrity: IntegrityService },
): void {
  handle('integrity:run', () => deps.integrity.runIntegrityCheck());
  handle('integrity:report', () => deps.integrity.getReport());
  handle('integrity:cleanOrphans', () => deps.integrity.cleanOrphans());
  handle('integrity:dismissHealReport', () => {
    deps.integrity.dismissHealReport();
    return null;
  });
}
