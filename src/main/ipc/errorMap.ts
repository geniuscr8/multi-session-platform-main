import { AppError } from '../../shared/errors.js';
import type { ErrorCode } from '../../shared/errorCodes.js';
import type { ErrorMap, MappedError } from './handler.js';

/**
 * Fixed user-facing messages (plan §7.7). Messages never contain file
 * contents, secrets, paths beyond %APPDATA%, or stack traces.
 */
const MESSAGES: Partial<Record<ErrorCode, string>> = {
  IPC_PAYLOAD_INVALID: 'The request was invalid.',
  IPC_CHANNEL_UNKNOWN: 'Unknown operation.',
  ACCOUNT_ID_INVALID: 'That account ID is not valid.',
  ACCOUNT_ID_DUPLICATE: 'An account with that ID already exists.',
  ACCOUNT_LABEL_INVALID: 'Enter a label between 1 and 80 characters.',
  ACCOUNT_URL_INVALID: 'Enter a valid http(s) URL.',
  ACCOUNT_EMAIL_INVALID: 'Enter a valid email address.',
  ACCOUNT_NOT_FOUND: 'Account not found.',
  GROUP_ID_INVALID: 'That group ID is not valid.',
  CONFIG_VALUE_INVALID: 'That setting value is not valid.',
  WORKSPACE_EMPTY: 'No windows are open.',
  LOCK_NOT_CONFIGURED: 'Set a master password first.',
  LOCK_ALREADY_CONFIGURED: 'A master password is already set.',
  LOCK_WRONG_PASSWORD: 'Incorrect password.',
  LOCK_RATE_LIMITED: 'Too many attempts. Try again shortly.',
  LOCK_APP_LOCKED: 'The app is locked.',
  LOCK_PASSWORD_WEAK: 'The password does not meet the requirements.',
  STORE_READ_FAILED: 'Saved data could not be read.',
  STORE_WRITE_FAILED: 'Saved data could not be written.',
  STORE_CORRUPT: 'Saved data could not be read. A backup was restored if one was available.',
  STORE_MIGRATION_FAILED: 'Saved data could not be upgraded.',
  STORE_VERSION_UNSUPPORTED: 'Saved data was created by a newer version of the app.',
  RECOVERY_REQUIRED: 'Some saved data needs your decision. Open Recovery to continue.',
  CRYPTO_TAG_MISMATCH: 'Data integrity check failed.',
  CRYPTO_KEY_UNWRAP_FAILED: 'Incorrect password.',
  SESSION_WINDOW_FAILED: 'The account window could not be opened.',
  SESSION_CLEAR_FAILED: 'The saved session could not be cleared.',
  SESSION_NOT_FOUND: 'Session not found.',
  BACKUP_CHECKSUM_MISMATCH: 'The backup file is damaged.',
  BACKUP_VERSION_UNSUPPORTED: 'The backup was created by a newer version.',
  TRANSFER_PASSWORD_WRONG: 'Incorrect backup password.',
  BACKUP_TOO_LARGE: 'The backup is too large.',
  ORPHAN_CLEANUP_BLOCKED:
    'Cleanup is paused until you review the recent data-recovery report.',
  UPDATE_BACKUP_FAILED: 'The safety backup before updating failed.',
  FS_PERMISSION_DENIED: 'The app does not have permission to access its data folder.',
  FS_DISK_FULL: 'There is not enough disk space.',
  APP_ALREADY_RUNNING: 'Multi-Session Platform is already running.',
  FEATURE_NOT_READY: 'This feature is not available yet.',
  NAVIGATION_BLOCKED: 'That navigation was blocked.',
  DOWNLOAD_BLOCKED: 'Downloads are blocked.',
  PERMISSION_DENIED: 'That permission was denied.',
  UNKNOWN_ERROR: 'Something went wrong.',
};

const RETRYABLE: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  'LOCK_RATE_LIMITED',
  'UPDATE_CHECK_FAILED',
]);

export const mapError: ErrorMap = (error): MappedError => {
  const code: ErrorCode = error instanceof AppError ? error.code : 'UNKNOWN_ERROR';
  return {
    code,
    message: MESSAGES[code] ?? 'Something went wrong.',
    retryable: RETRYABLE.has(code),
  };
};
