import type { ErrorCode } from '../../shared/errorCodes.js';
import type { AccountPatch } from '../../shared/types.js';
import type { ChannelId } from '../../shared/ipc-contract.js';
import { isRecord } from '../accounts/validation.js';
import type { Validator, ValidatorMap } from './handler.js';

/**
 * One validator per channel (plan §7.6). Extra keys are rejected.
 * Stub channels accept any payload until their phase defines the model.
 */
type Rec = Record<string, unknown>;

const invalid = (): { ok: false; code: ErrorCode } => ({
  ok: false,
  code: 'IPC_PAYLOAD_INVALID',
});

function keysOk(payload: unknown, required: readonly string[], optional: readonly string[] = []): Rec | null {
  if (!isRecord(payload)) return null;
  const allowed = new Set([...required, ...optional]);
  for (const key of Object.keys(payload)) {
    if (!allowed.has(key)) return null;
  }
  for (const key of required) {
    if (!(key in payload)) return null;
  }
  return payload;
}

const emptyPayload = <C extends ChannelId>(): Validator<C> => (payload) => {
  if (payload !== undefined && (!isRecord(payload) || Object.keys(payload).length !== 0)) {
    return invalid();
  }
  return { ok: true, value: {} as never };
};

const validateId = (payload: unknown): { ok: true; value: { id: string } } | { ok: false; code: ErrorCode } => {
  const rec = keysOk(payload, ['id']);
  if (rec === null || typeof rec['id'] !== 'string') return invalid();
  return { ok: true, value: { id: rec['id'] } };
};

const PATCH_KEYS: ReadonlySet<string> = new Set<keyof AccountPatch>([
  'label',
  'url',
  'group',
  'tags',
  'notes',
  'pinned',
  'userAgent',
  'adblockEnabled',
  'healthCheckExempt',
  'email',
  'deviceProfile',
  'windowState',
  'healthStatus',
  'lastVerifiedAt',
  'lastOpenedAt',
]);

export const validators: ValidatorMap = {
  // app
  'app:getVersion': emptyPayload(),
  'app:getPaths': emptyPayload(),
  'app:quit': emptyPayload(),
  'app:wipeAll': (payload) => {
    const rec = keysOk(payload, ['confirm']);
    if (rec === null || typeof rec['confirm'] !== 'string') return invalid();
    return { ok: true, value: { confirm: rec['confirm'] } };
  },
  'app:openCrashesFolder': emptyPayload(),
  'app:copyText': (payload) => {
    const rec = keysOk(payload, ['text']);
    if (rec === null || typeof rec['text'] !== 'string' || rec['text'].length > 1_000_000) {
      return invalid();
    }
    return { ok: true, value: { text: rec['text'] } };
  },
  // lock
  'lock:status': emptyPayload(),
  'lock:setup': (payload) => {
    const rec = keysOk(payload, ['password']);
    if (rec === null || typeof rec['password'] !== 'string') return invalid();
    return { ok: true, value: { password: rec['password'] } };
  },
  'lock:unlock': (payload) => {
    const rec = keysOk(payload, ['password']);
    if (rec === null || typeof rec['password'] !== 'string') return invalid();
    return { ok: true, value: { password: rec['password'] } };
  },
  'lock:lock': emptyPayload(),
  'lock:changePassword': (payload) => {
    const rec = keysOk(payload, ['oldPassword', 'newPassword']);
    if (rec === null || typeof rec['oldPassword'] !== 'string' || typeof rec['newPassword'] !== 'string') {
      return invalid();
    }
    return { ok: true, value: { oldPassword: rec['oldPassword'], newPassword: rec['newPassword'] } };
  },
  // accounts
  'accounts:list': emptyPayload(),
  'accounts:get': validateId,
  'accounts:add': (payload) => {
    const rec = keysOk(payload, ['label', 'url'], ['id', 'group']);
    if (rec === null) return invalid();
    const label = rec['label'];
    const url = rec['url'];
    const id = rec['id'];
    const group = rec['group'];
    if (typeof label !== 'string' || typeof url !== 'string') return invalid();
    if (id !== undefined && typeof id !== 'string') return invalid();
    if (group !== undefined && group !== null && typeof group !== 'string') return invalid();
    return {
      ok: true,
      value: {
        label,
        url,
        ...(id !== undefined ? { id } : {}),
        ...(group !== undefined ? { group } : {}),
      },
    };
  },
  'accounts:update': (payload) => {
    const rec = keysOk(payload, ['id', 'patch']);
    if (rec === null || typeof rec['id'] !== 'string' || !isRecord(rec['patch'])) return invalid();
    for (const key of Object.keys(rec['patch'])) {
      if (!PATCH_KEYS.has(key)) return invalid();
    }
    return { ok: true, value: { id: rec['id'], patch: rec['patch'] } };
  },
  'accounts:remove': (payload) => {
    const rec = keysOk(payload, ['id'], ['removePartition']);
    if (rec === null || typeof rec['id'] !== 'string') return invalid();
    const removePartition = rec['removePartition'];
    if (removePartition !== undefined && typeof removePartition !== 'boolean') return invalid();
    return {
      ok: true,
      value: { id: rec['id'], ...(removePartition !== undefined ? { removePartition } : {}) },
    };
  },
  'accounts:reorder': (payload) => {
    const rec = keysOk(payload, ['ids']);
    if (rec === null || !Array.isArray(rec['ids'])) return invalid();
    const ids = rec['ids'];
    if (!ids.every((id): id is string => typeof id === 'string')) return invalid();
    return { ok: true, value: { ids } };
  },
  'accounts:open': validateId,
  'accounts:copyEmail': validateId,
  'accounts:openExternal': validateId,
  'accounts:openMany': (payload) => {
    const rec = keysOk(payload, ['ids']);
    if (rec === null || !Array.isArray(rec['ids']) || !rec['ids'].every((v) => typeof v === 'string')) return invalid();
    return { ok: true, value: { ids: rec['ids'] } };
  },
  // groups
  'groups:list': emptyPayload(),
  'groups:add': (payload) => {
    const rec = keysOk(payload, ['id', 'label', 'color']);
    if (
      rec === null ||
      typeof rec['id'] !== 'string' ||
      typeof rec['label'] !== 'string' ||
      typeof rec['color'] !== 'string'
    ) {
      return invalid();
    }
    return { ok: true, value: { id: rec['id'], label: rec['label'], color: rec['color'] } };
  },
  'groups:update': (payload) => {
    const rec = keysOk(payload, ['id', 'patch']);
    if (rec === null || typeof rec['id'] !== 'string' || !isRecord(rec['patch'])) return invalid();
    const patch: { label?: string; color?: string } = {};
    for (const [key, value] of Object.entries(rec['patch'])) {
      if (key !== 'label' && key !== 'color') return invalid();
      if (typeof value !== 'string') return invalid();
      patch[key] = value;
    }
    return { ok: true, value: { id: rec['id'], patch } };
  },
  'groups:remove': (payload) => {
    const result = validateId(payload);
    return result;
  },
  // settings
  'settings:get': emptyPayload(),
  'settings:set': (payload) => {
    const rec = keysOk(payload, ['patch']);
    if (rec === null || !isRecord(rec['patch'])) return invalid();
    return { ok: true, value: { patch: rec['patch'] } };
  },
  'settings:reset': emptyPayload(),
  // stubs
  'sessions:status': validateId,
  'sessions:checkNow': validateId,
  'sessions:clear': validateId,
  'sessions:listOpen': emptyPayload(),
  'sessions:closeWindow': validateId,
  'sessions:screenshot': validateId,
  'sessions:extract': validateId,
  'sessions:networkLog': (payload) => {
    const rec = keysOk(payload, ['id'], ['limit']);
    if (rec === null || typeof rec['id'] !== 'string') return invalid();
    const limit = rec['limit'];
    if (limit !== undefined && (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 1000)) {
      return invalid();
    }
    return { ok: true, value: { id: rec['id'], ...(limit !== undefined ? { limit } : {}) } };
  },
  'sessions:networkClear': validateId,
  'audit:list': (payload) => {
    const rec = payload === undefined ? {} : keysOk(payload, [], ['range', 'types', 'subjectId', 'page']);
    if (rec === null) return invalid();
    const range = rec['range'];
    if (range !== undefined && range !== 'today' && range !== '7d' && range !== '30d' && range !== 'all') return invalid();
    const types = rec['types'];
    if (types !== undefined && (!Array.isArray(types) || !types.every((t) => typeof t === 'string'))) return invalid();
    const subjectId = rec['subjectId'];
    if (subjectId !== undefined && subjectId !== null && typeof subjectId !== 'string') return invalid();
    const page = rec['page'];
    if (page !== undefined && (typeof page !== 'number' || !Number.isInteger(page) || page < 1)) return invalid();
    return { ok: true, value: rec };
  },
  'audit:export': (payload) => {
    const rec = keysOk(payload, ['format'], ['password']);
    if (rec === null || (rec['format'] !== 'encrypted' && rec['format'] !== 'json')) return invalid();
    if (rec['password'] !== undefined && typeof rec['password'] !== 'string') return invalid();
    return { ok: true, value: rec as never };
  },
  'audit:verify': emptyPayload(),
  'backup:list': emptyPayload(),
  'backup:create': (payload) => {
    const rec = keysOk(payload, ['kind'], ['password']);
    if (rec === null || (rec['kind'] !== 'auto' && rec['kind'] !== 'manual')) return invalid();
    if (rec['password'] !== undefined && typeof rec['password'] !== 'string') return invalid();
    return { ok: true, value: rec as never };
  },
  'backup:verify': (payload) => {
    const rec = keysOk(payload, ['filename'], ['password']);
    if (rec === null || typeof rec['filename'] !== 'string') return invalid();
    if (rec['password'] !== undefined && typeof rec['password'] !== 'string') return invalid();
    return { ok: true, value: rec as never };
  },
  'backup:restore': (payload) => {
    const rec = keysOk(payload, ['filename', 'mode'], ['password']);
    if (rec === null || typeof rec['filename'] !== 'string') return invalid();
    if (rec['mode'] !== 'merge' && rec['mode'] !== 'replace') return invalid();
    if (rec['password'] !== undefined && typeof rec['password'] !== 'string') return invalid();
    return { ok: true, value: rec as never };
  },
  'backup:delete': (payload) => {
    const rec = keysOk(payload, ['filename']);
    if (rec === null || typeof rec['filename'] !== 'string') return invalid();
    return { ok: true, value: { filename: rec['filename'] } };
  },
  'diagnostics:snapshot': emptyPayload(),
  'integrity:run': emptyPayload(),
  'integrity:cleanOrphans': emptyPayload(),
  'integrity:report': emptyPayload(),
  'integrity:dismissHealReport': emptyPayload(),
  'templates:list': emptyPayload(),
  'templates:add': (payload) => {
    const rec = keysOk(payload, ['label', 'accountIds'], ['staggerMs']);
    if (rec === null || typeof rec['label'] !== 'string' || !Array.isArray(rec['accountIds'])) return invalid();
    if (!rec['accountIds'].every((v) => typeof v === 'string')) return invalid();
    const stagger = rec['staggerMs'];
    if (stagger !== undefined && typeof stagger !== 'number') return invalid();
    return { ok: true, value: rec as never };
  },
  'templates:update': (payload) => {
    const rec = keysOk(payload, ['id', 'patch']);
    if (rec === null || typeof rec['id'] !== 'string' || !isRecord(rec['patch'])) return invalid();
    for (const key of Object.keys(rec['patch'])) {
      if (key !== 'label' && key !== 'accountIds' && key !== 'staggerMs') return invalid();
    }
    return { ok: true, value: rec as never };
  },
  'templates:remove': validateId,
  'templates:apply': validateId,
  'workspaces:list': emptyPayload(),
  'workspaces:save': (payload) => {
    const rec = keysOk(payload, ['label']);
    if (rec === null || typeof rec['label'] !== 'string') return invalid();
    return { ok: true, value: { label: rec['label'] } };
  },
  'workspaces:open': validateId,
  'workspaces:update': (payload) => {
    const rec = keysOk(payload, ['id', 'patch']);
    if (rec === null || typeof rec['id'] !== 'string' || !isRecord(rec['patch'])) return invalid();
    for (const key of Object.keys(rec['patch'])) {
      if (key !== 'label' && key !== 'slots') return invalid();
    }
    return { ok: true, value: rec as never };
  },
  'workspaces:remove': validateId,
  'update:status': emptyPayload(),
  'update:check': emptyPayload(),
  'update:install': emptyPayload(),
  'update:skipVersion': (payload) => {
    const rec = keysOk(payload, ['version']);
    if (rec === null || typeof rec['version'] !== 'string') return invalid();
    return { ok: true, value: { version: rec['version'] } };
  },
  'recovery:crashHistory': emptyPayload(),
  'recovery:reopenLastSession': (payload) => {
    const rec = payload === undefined ? {} : keysOk(payload, [], ['ids', 'ignore']);
    if (rec === null) return invalid();
    const ids = rec['ids'];
    if (ids !== undefined && (!Array.isArray(ids) || !ids.every((v) => typeof v === 'string'))) return invalid();
    const ignore = rec['ignore'];
    if (ignore !== undefined && typeof ignore !== 'boolean') return invalid();
    return { ok: true, value: rec };
  },
  'recovery:rollback': (payload) => {
    const rec = keysOk(payload, ['filename'], ['password']);
    if (rec === null || typeof rec['filename'] !== 'string') return invalid();
    if (rec['password'] !== undefined && typeof rec['password'] !== 'string') return invalid();
    return { ok: true, value: rec as never };
  },
  'recovery:repairStore': (payload) => {
    const rec = keysOk(payload, ['store']);
    if (rec === null || typeof rec['store'] !== 'string') return invalid();
    return { ok: true, value: { store: rec['store'] } };
  },
  'recovery:resetStore': (payload) => {
    const rec = keysOk(payload, ['store', 'confirm']);
    if (rec === null || typeof rec['store'] !== 'string' || typeof rec['confirm'] !== 'string') return invalid();
    return { ok: true, value: { store: rec['store'], confirm: rec['confirm'] } };
  },
};
