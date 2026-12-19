import { createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { BACKUP_MAGIC, BACKUP_MAX_PAYLOAD_BYTES } from '../../shared/constants.js';
import { AppError } from '../../shared/errors.js';
import type { Account, AuditRecord, BackupInfo, BackupKind, Config, Group } from '../../shared/types.js';
import { mergeConfig } from '../accounts/configStore.js';
import { validateAccountList, validateConfig, validateGroupList } from '../accounts/validation.js';

/**
 * Backup bundle `.msbackup` (plan §7.10, D-05):
 *   magic "MSBK" | version u16LE | manifestLen u32LE | manifest JSON
 *   | payloadLen u32LE | IV(12) | AES-256-GCM ciphertext | tag(16)
 * AAD covers every header byte. One adjustment: the manifest `checksum`
 * digits are zeroed in the AAD copy on both sides — the checksum is over
 * the ciphertext, which itself depends on the AAD, so including the
 * digits verbatim would require an infeasible fixed point. Tampering
 * with the digits is still detected by the checksum comparison.
 * Payload is capped at 64 MB and processed in memory; partitions are
 * never included.
 */
export const BACKUP_VERSION = 1;
export const BACKUP_MAX_ACCOUNTS = 1000;

export interface BackupManifest {
  format: 'msbackup';
  formatVersion: 1;
  createdAt: string;
  appVersion: string;
  kind: BackupKind;
  kdf:
    | { algorithm: 'none' }
    | {
        algorithm: 'argon2id';
        memoryKiB: number;
        iterations: number;
        parallelism: number;
        salt: string;
      };
  payloadBytes: number;
  checksum: string;
  verifiedAt: string | null;
}

export interface BackupPayload {
  accounts: Account[];
  groups: Group[];
  config: Config;
  auditLog: AuditRecord[] | null;
}


export type { BackupInfo, BackupKind };

const sha256Hex = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

export function validateBackupPayload(value: unknown): BackupPayload {
  if (typeof value !== 'object' || value === null) {
    throw new AppError('BACKUP_READ_FAILED', 'backup payload is malformed');
  }
  const payload = value as Record<string, unknown>;
  const accounts = validateAccountList(payload['accounts']);
  if (!accounts.ok) throw new AppError(accounts.code);
  if (accounts.value.length > BACKUP_MAX_ACCOUNTS) throw new AppError('BACKUP_TOO_LARGE');
  const groups = validateGroupList(payload['groups']);
  if (!groups.ok) throw new AppError(groups.code);
  const config = validateConfig(mergeConfig(payload['config']));
  if (!config.ok) throw new AppError(config.code);
  const auditLog = payload['auditLog'];
  if (auditLog !== null && !Array.isArray(auditLog)) {
    throw new AppError('BACKUP_READ_FAILED', 'backup audit log is malformed');
  }
  return {
    accounts: accounts.value,
    groups: groups.value,
    config: config.value,
    auditLog: (auditLog as AuditRecord[] | null) ?? null,
  };
}

export interface EncryptBundleOptions {
  kind: BackupKind;
  appVersion: string;
  createdAt: string;
  key: Uint8Array;
  kdf: BackupManifest['kdf'];
  iv: Uint8Array;
}

function aadWithZeroedChecksum(headerBytes: Uint8Array): Buffer {
  const copy = Buffer.from(headerBytes);
  const marker = Buffer.from('"checksum":"', 'utf8');
  const at = copy.indexOf(marker);
  if (at >= 0) {
    const start = at + marker.length;
    for (let i = start; i < Math.min(start + 64, copy.length); i += 1) {
      copy[i] = 0x30; // '0'
    }
  }
  return copy;
}

export function encryptBundleBytes(
  payload: BackupPayload,
  options: EncryptBundleOptions,
): Uint8Array {
  if (payload.accounts.length > BACKUP_MAX_ACCOUNTS) throw new AppError('BACKUP_TOO_LARGE');
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  if (plaintext.length > BACKUP_MAX_PAYLOAD_BYTES) throw new AppError('BACKUP_TOO_LARGE');
  const iv = Buffer.from(options.iv);
  if (iv.length !== 12) throw new AppError('BACKUP_READ_FAILED', 'IV must be 12 bytes');
  const payloadLength = 12 + plaintext.length + 16;

  const buildManifest = (checksum: string): Buffer => {
    const manifest: BackupManifest = {
      format: 'msbackup',
      formatVersion: BACKUP_VERSION,
      createdAt: options.createdAt,
      appVersion: options.appVersion,
      kind: options.kind,
      kdf: options.kdf,
      payloadBytes: plaintext.length,
      checksum,
      verifiedAt: null,
    };
    return Buffer.from(JSON.stringify(manifest), 'utf8');
  };
  const buildHeader = (manifestBytes: Buffer): Buffer => {
    const head = Buffer.alloc(10 + manifestBytes.length + 4);
    head.write(BACKUP_MAGIC, 0, 'ascii');
    head.writeUInt16LE(BACKUP_VERSION, 4);
    head.writeUInt32LE(manifestBytes.length, 6);
    manifestBytes.copy(head, 10);
    head.writeUInt32LE(payloadLength, 10 + manifestBytes.length);
    return head;
  };

  const placeholder = buildManifest('0'.repeat(64));
  const header = buildHeader(placeholder);
  const cipher = createCipheriv('aes-256-gcm', options.key, iv);
  cipher.setAAD(aadWithZeroedChecksum(header));
  const body = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const segment = Buffer.concat([iv, body, cipher.getAuthTag()]);
  const manifestBytes = buildManifest(sha256Hex(segment));
  if (manifestBytes.length !== placeholder.length) {
    throw new AppError('BACKUP_WRITE_FAILED', 'manifest length changed');
  }
  return new Uint8Array(Buffer.concat([buildHeader(manifestBytes), segment]));
}

export interface ParsedBundle {
  manifest: BackupManifest;
  headerBytes: Uint8Array;
  segment: Uint8Array;
  checksumOk: boolean;
}

export function parseBundle(bytes: Uint8Array): ParsedBundle {
  const buf = Buffer.from(bytes);
  if (buf.length < 10 + 4 + 12 + 16) throw new AppError('BACKUP_READ_FAILED', 'bundle is too small');
  if (buf.subarray(0, 4).toString('ascii') !== BACKUP_MAGIC) {
    throw new AppError('BACKUP_READ_FAILED', 'bad bundle magic');
  }
  const version = buf.readUInt16LE(4);
  if (version !== BACKUP_VERSION) throw new AppError('BACKUP_VERSION_UNSUPPORTED');
  const manifestLength = buf.readUInt32LE(6);
  if (10 + manifestLength + 4 > buf.length) {
    throw new AppError('BACKUP_READ_FAILED', 'truncated manifest');
  }
  let manifest: BackupManifest;
  try {
    manifest = JSON.parse(buf.subarray(10, 10 + manifestLength).toString('utf8')) as BackupManifest;
  } catch {
    throw new AppError('BACKUP_READ_FAILED', 'manifest is not valid JSON');
  }
  if (manifest.format !== 'msbackup' || manifest.formatVersion !== BACKUP_VERSION) {
    throw new AppError('BACKUP_VERSION_UNSUPPORTED');
  }
  const payloadOffset = 10 + manifestLength;
  const payloadLength = buf.readUInt32LE(payloadOffset);
  if (payloadLength < 12 + 16 || payloadOffset + 4 + payloadLength > buf.length) {
    throw new AppError('BACKUP_READ_FAILED', 'truncated payload');
  }
  if (payloadLength - 12 - 16 > BACKUP_MAX_PAYLOAD_BYTES) throw new AppError('BACKUP_TOO_LARGE');
  const segment = buf.subarray(payloadOffset + 4, payloadOffset + 4 + payloadLength);
  return {
    manifest,
    headerBytes: new Uint8Array(buf.subarray(0, payloadOffset + 4)),
    segment: new Uint8Array(segment),
    checksumOk: sha256Hex(segment) === manifest.checksum,
  };
}

export function decryptBundleBytes(
  bytes: Uint8Array,
  key: Uint8Array,
): { manifest: BackupManifest; payload: BackupPayload } {
  const parsed = parseBundle(bytes);
  if (!parsed.checksumOk) throw new AppError('BACKUP_CHECKSUM_MISMATCH');
  const segment = Buffer.from(parsed.segment);
  const iv = segment.subarray(0, 12);
  const ciphertext = segment.subarray(12, segment.length - 16);
  const tag = segment.subarray(segment.length - 16);
  let plaintext: Buffer;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(aadWithZeroedChecksum(parsed.headerBytes));
    decipher.setAuthTag(tag);
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  } catch {
    throw new AppError('TRANSFER_PASSWORD_WRONG');
  }
  let raw: unknown;
  try {
    raw = JSON.parse(plaintext.toString('utf8')) as unknown;
  } catch {
    throw new AppError('BACKUP_READ_FAILED', 'payload is not valid JSON');
  }
  return { manifest: parsed.manifest, payload: validateBackupPayload(raw) };
}

export function bundleChecksum(bytes: Uint8Array): string {
  return sha256Hex(parseBundle(bytes).segment);
}
