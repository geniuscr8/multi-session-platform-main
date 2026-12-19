import { AppError } from '../../shared/errors.js';
import type { Account, BulkOpenResult, Template } from '../../shared/types.js';
import type { AuditHook } from '../ipc/handler.js';
import type { ClockPort, FileSystemPort, RandomSource, ScreenPort } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import type { WindowRegistry } from '../windows/registry.js';
import { createJsonStore, type JsonStore, type StoreEncryption } from '../accounts/store.js';
import type { RecoveryRegistry } from '../accounts/recovery.js';
import { defaultPlacement } from '../windows/windowState.js';

/**
 * Templates and bulk open (plan Phase 22): reusable account sets applied
 * with stagger and cascade; bulk open capped at 20 with pre-validation.
 */
export const TEMPLATE_MAX_ACCOUNTS = 20;
export const BULK_MAX_ACCOUNTS = 20;

export interface TemplateStoreDeps {
  fs: FileSystemPort;
  clock: ClockPort;
  logger: Logger;
  recovery: RecoveryRegistry;
  paths: AppPaths;
  random: RandomSource;
  encryption?: StoreEncryption;
  guardLocked?: () => boolean;
}

export interface TemplateStore {
  list(): Promise<Template[]>;
  get(id: string): Promise<Template>;
  add(template: Template): Promise<Template>;
  update(id: string, patch: Partial<Pick<Template, 'label' | 'accountIds' | 'staggerMs'>>): Promise<Template>;
  remove(id: string): Promise<void>;
  saveAll(templates: Template[]): Promise<void>;
}

export function validateTemplate(value: unknown): { ok: true; value: Template } | { ok: false } {
  if (typeof value !== 'object' || value === null) return { ok: false };
  const t = value as Record<string, unknown>;
  if (
    typeof t['id'] !== 'string' ||
    typeof t['label'] !== 'string' ||
    !Array.isArray(t['accountIds']) ||
    t['accountIds'].length < 1 ||
    t['accountIds'].length > TEMPLATE_MAX_ACCOUNTS ||
    !t['accountIds'].every((id) => typeof id === 'string') ||
    typeof t['staggerMs'] !== 'number' ||
    t['staggerMs'] < 0 ||
    t['staggerMs'] > 5000 ||
    typeof t['createdAt'] !== 'string' ||
    typeof t['updatedAt'] !== 'string' ||
    t['schemaVersion'] !== 1
  ) {
    return { ok: false };
  }
  return { ok: true, value: t as unknown as Template };
}

export function validateTemplateList(
  value: unknown,
): { ok: true; value: Template[] } | { ok: false; code: 'STORE_CORRUPT' } {
  if (!Array.isArray(value)) return { ok: false, code: 'STORE_CORRUPT' };
  const out: Template[] = [];
  for (const item of value) {
    const parsed = validateTemplate(item);
    if (!parsed.ok) return { ok: false, code: 'STORE_CORRUPT' };
    out.push(parsed.value);
  }
  return { ok: true, value: out };
}

export function createTemplateStore(deps: TemplateStoreDeps): TemplateStore {
  const { fs, clock, logger, recovery, paths } = deps;
  const store: JsonStore<Template[]> = createJsonStore<Template[]>({
    name: 'templates',
    file: deps.encryption !== undefined ? paths.templatesEncFile : paths.templatesFile,
    dataDir: paths.dataDir,
    fs,
    clock,
    logger,
    recovery,
    parse: (input) => validateTemplateList(input),
    serialize: (templates) => templates,
    defaults: () => [],
    ...(deps.encryption !== undefined ? { encryption: deps.encryption } : {}),
    ...(deps.guardLocked !== undefined ? { lockedWhen: deps.guardLocked } : {}),
    hasOtherArtifacts: () => Promise.resolve(false),
  });

  return {
    list: () => store.load(),
    get: async (id) => {
      const found = (await store.load()).find((t) => t.id === id);
      if (found === undefined) throw new AppError('ACCOUNT_NOT_FOUND', 'template not found');
      return found;
    },
    add: (template) =>
      store.mutate((templates) => {
        if (templates.some((t) => t.id === template.id)) {
          throw new AppError('ACCOUNT_ID_DUPLICATE', 'template ID already exists');
        }
        return { next: [...templates, template], result: template };
      }),
    update: (id, patch) =>
      store.mutate((templates) => {
        const index = templates.findIndex((t) => t.id === id);
        if (index < 0) throw new AppError('ACCOUNT_NOT_FOUND', 'template not found');
        const current = templates[index] as Template;
        const next: Template = {
          ...current,
          ...(patch.label !== undefined ? { label: patch.label } : {}),
          ...(patch.accountIds !== undefined ? { accountIds: patch.accountIds } : {}),
          ...(patch.staggerMs !== undefined ? { staggerMs: patch.staggerMs } : {}),
          updatedAt: clock.nowIso(),
        };
        if (!validateTemplate(next).ok) throw new AppError('IPC_PAYLOAD_INVALID', 'template is invalid');
        const all = [...templates];
        all[index] = next;
        return { next: all, result: next };
      }),
    saveAll: (templates) => store.save(templates),
    remove: (id) =>
      store.mutate((templates) => {
        if (!templates.some((t) => t.id === id)) {
          throw new AppError('ACCOUNT_NOT_FOUND', 'template not found');
        }
        return { next: templates.filter((t) => t.id !== id), result: undefined };
      }),
  };
}

export interface TemplateServiceDeps {
  store: () => TemplateStore;
  getAccount: (id: string) => Promise<Account>;
  openAccount: (account: Account) => string;
  registry: WindowRegistry;
  screen?: ScreenPort;
  audit: AuditHook;
  clock: ClockPort;
  random: RandomSource;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export class TemplateService {
  private readonly applying = new Set<string>();

  constructor(private readonly deps: TemplateServiceDeps) {}

  list(): Promise<Template[]> {
    return this.deps.store().list();
  }

  async save(label: string, accountIds: string[], staggerMs = 500): Promise<Template> {
    const cleanLabel = label.trim();
    if (cleanLabel.length < 1 || cleanLabel.length > 80) {
      throw new AppError('ACCOUNT_LABEL_INVALID', 'template label is required');
    }
    if (accountIds.length < 1 || accountIds.length > TEMPLATE_MAX_ACCOUNTS) {
      throw new AppError('BULK_TOO_MANY', 'a template holds 1 to 20 accounts');
    }
    if (staggerMs < 0 || staggerMs > 5000) {
      throw new AppError('IPC_PAYLOAD_INVALID', 'stagger must be 0 to 5000 ms');
    }
    const now = this.deps.clock.nowIso();
    const id = [...this.deps.random.bytes(8)].map((b) => b.toString(16).padStart(2, '0')).join('');
    const template: Template = {
      id,
      label: cleanLabel,
      accountIds: [...accountIds],
      staggerMs,
      createdAt: now,
      updatedAt: now,
      schemaVersion: 1,
    };
    const saved = await this.deps.store().add(template);
    this.deps.audit.record('template.save', saved.id, { count: accountIds.length });
    return saved;
  }

  async update(
    id: string,
    patch: Partial<Pick<Template, 'label' | 'accountIds' | 'staggerMs'>>,
  ): Promise<Template> {
    return this.deps.store().update(id, patch);
  }

  async remove(id: string): Promise<void> {
    await this.deps.store().remove(id);
    this.deps.audit.record('template.remove', id, {});
  }

  async apply(id: string): Promise<BulkOpenResult> {
    if (this.applying.has(id)) throw new AppError('TEMPLATE_APPLY_IN_PROGRESS');
    this.applying.add(id);
    try {
      const template = await this.deps.store().get(id);
      const result = await bulkOpenAccounts(template.accountIds, {
        getAccount: this.deps.getAccount,
        openAccount: this.deps.openAccount,
        registry: this.deps.registry,
        sleep: this.deps.sleep ?? defaultSleep,
        staggerMs: template.staggerMs,
        ...(this.deps.screen !== undefined ? { cascade: { screen: this.deps.screen } } : {}),
      });
      this.deps.audit.record('template.apply', template.id, {
        count: result.opened + result.focused,
      });
      return result;
    } finally {
      this.applying.delete(id);
    }
  }
}

export interface BulkOpenDeps {
  getAccount: (id: string) => Promise<Account>;
  openAccount: (account: Account) => string;
  registry: WindowRegistry;
  sleep?: (ms: number) => Promise<void>;
  staggerMs?: number;
  cascade?: { screen: ScreenPort };
}

/**
 * Open many accounts sequentially. More than 20 is rejected before any
 * window opens. Missing accounts are skipped and counted.
 */
export async function bulkOpenAccounts(
  ids: string[],
  deps: BulkOpenDeps,
): Promise<BulkOpenResult> {
  if (ids.length > BULK_MAX_ACCOUNTS) throw new AppError('BULK_TOO_MANY');
  const sleep = deps.sleep ?? defaultSleep;
  const staggerMs = deps.staggerMs ?? 500;
  const result: BulkOpenResult = { opened: 0, focused: 0, skipped: 0 };
  const cascadeBase =
    deps.cascade !== undefined ? defaultPlacement(deps.cascade.screen) : null;
  let cascadeIndex = 0;

  for (const [index, id] of ids.entries()) {
    let account: Account;
    try {
      account = await deps.getAccount(id);
    } catch {
      result.skipped += 1;
      continue;
    }
    const existing = deps.registry.get(id);
    if (existing !== undefined && !existing.isDestroyed()) {
      existing.focus();
      result.focused += 1;
      continue;
    }
    if (index > 0 && staggerMs > 0) await sleep(staggerMs);

    let toOpen = account;
    if (cascadeBase !== null) {
      const offset = cascadeIndex * 40;
      toOpen = {
        ...account,
        windowState: {
          x: cascadeBase.x + offset,
          y: cascadeBase.y + offset,
          width: cascadeBase.width,
          height: cascadeBase.height,
          maximized: false,
          zoomLevel: account.windowState?.zoomLevel ?? 0,
        },
      };
      cascadeIndex += 1;
    }
    deps.openAccount(toOpen);
    result.opened += 1;
  }
  return result;
}
