/** App data directory name under the OS user-data root (plan §5.2/§6). */
export const APP_DIR = 'multi-session-app';

/** Encrypted-store envelope magic (plan §7.5). */
export const MAGIC = 'MSP1';

/** Backup bundle magic (plan §7.10). */
export const BACKUP_MAGIC = 'MSBK';

/** Current model schema version (plan §7.5/§7.8; config schema is v3). */
export const SCHEMA_VERSION = 1;

/**
 * AES-256-GCM envelope layout (plan §7.5, frozen; golden-vector tested):
 * magic(4 = "MSP1") | formatVersion(u16 LE = 1) | keyId(u16 LE)
 * | IV(12) | ciphertext | tag(16)
 */
export const ENVELOPE = {
  magic: MAGIC,
  formatVersion: 1,
  magicBytes: 4,
  formatVersionOffset: 4,
  formatVersionBytes: 2,
  keyIdOffset: 6,
  keyIdBytes: 2,
  ivOffset: 8,
  ivBytes: 12,
  headerBytes: 20,
  tagBytes: 16,
} as const;

/** HKDF domain-separated store-key labels (plan §7.5). */
export const STORE_KEY_LABELS = {
  accounts: 'msp/v1/store/accounts',
  groups: 'msp/v1/store/groups',
  config: 'msp/v1/store/config',
  audit: 'msp/v1/store/audit',
  workspaces: 'msp/v1/store/workspaces',
  templates: 'msp/v1/store/templates',
  lastSession: 'msp/v1/store/last-session',
  backup: 'msp/v1/backup',
} as const;

/** Backup payload cap in bytes (plan D-05 / §7.10). */
export const BACKUP_MAX_PAYLOAD_BYTES = 64 * 1024 * 1024;
