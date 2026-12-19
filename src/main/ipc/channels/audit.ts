import { AppError } from '../../../shared/errors.js';
import type { AuditExportService } from '../../backup/auditExport.js';
import type { AuditLog } from '../../system/auditLog.js';
import type { HandleFn } from '../handler.js';

/** Audit listing, export, and verification (plan Phases 19/30). */
export function registerAuditChannels(
  handle: HandleFn,
  deps: { auditLog: AuditLog; auditExport: AuditExportService },
): void {
  handle('audit:list', (query) => deps.auditLog.list(query));
  handle('audit:export', async ({ password, format }) => {
    if (format === 'encrypted') {
      if (password === undefined) throw new AppError('TRANSFER_PASSWORD_WRONG');
      return deps.auditExport.exportEncrypted(password);
    }
    return deps.auditExport.exportJson();
  });
  handle('audit:verify', () => deps.auditExport.verify());
}
