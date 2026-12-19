import { writeAtomic } from '../accounts/atomicWrite.js';
import type { FileSystemPort } from '../platform/types.js';

/**
 * Pre-unlock security events (plan §7.5/§6.1): type and time only, no
 * account data. Imported into the encrypted audit log after unlock
 * (Phase 19 hook) and then emptied.
 */
export interface SecurityEvent {
  type: string;
  at: string;
}

async function readEvents(fs: FileSystemPort, file: string): Promise<SecurityEvent[]> {
  if (!(await fs.exists(file))) return [];
  const raw = await fs.readText(file);
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is SecurityEvent =>
        typeof entry === 'object' &&
        entry !== null &&
        typeof (entry as SecurityEvent).type === 'string' &&
        typeof (entry as SecurityEvent).at === 'string',
    );
  } catch {
    return [];
  }
}

export async function appendSecurityEvent(
  fs: FileSystemPort,
  file: string,
  event: SecurityEvent,
): Promise<void> {
  const events = await readEvents(fs, file);
  events.push(event);
  await writeAtomic(fs, file, `${JSON.stringify(events)}\n`);
}

export async function readAndClearSecurityEvents(
  fs: FileSystemPort,
  file: string,
): Promise<SecurityEvent[]> {
  const events = await readEvents(fs, file);
  if (events.length > 0) {
    await writeAtomic(fs, file, '[]\n');
  }
  return events;
}
