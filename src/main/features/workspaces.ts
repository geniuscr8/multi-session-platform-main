import { AppError } from '../../shared/errors.js';
import type { Account, Workspace, WorkspaceOpenResult, WorkspaceSlot } from '../../shared/types.js';
import type { AuditHook } from '../ipc/handler.js';
import type { ClockPort, FileSystemPort, RandomSource } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import type { WindowRegistry } from '../windows/registry.js';
import { createJsonStore, type JsonStore, type StoreEncryption } from '../accounts/store.js';
import type { RecoveryRegistry } from '../accounts/recovery.js';

/**
 * Workspaces (plan Phase 21): save the currently open windows with live
 * geometry, reopen in one click (staggered), rename/edit membership,
 * delete without closing windows.
 */
export interface WorkspaceStoreDeps {
  fs: FileSystemPort;
  clock: ClockPort;
  logger: Logger;
  recovery: RecoveryRegistry;
  paths: AppPaths;
  random: RandomSource;
  encryption?: StoreEncryption;
  guardLocked?: () => boolean;
}

export interface WorkspaceStore {
  list(): Promise<Workspace[]>;
  get(id: string): Promise<Workspace>;
  add(workspace: Workspace): Promise<Workspace>;
  update(id: string, patch: Partial<Pick<Workspace, 'label' | 'slots'>>): Promise<Workspace>;
  remove(id: string): Promise<void>;
  saveAll(workspaces: Workspace[]): Promise<void>;
}

function isSlot(value: unknown): value is WorkspaceSlot {
  if (typeof value !== 'object' || value === null) return false;
  const s = value as Record<string, unknown>;
  return (
    typeof s['accountId'] === 'string' &&
    typeof s['x'] === 'number' &&
    typeof s['y'] === 'number' &&
    typeof s['width'] === 'number' &&
    typeof s['height'] === 'number' &&
    typeof s['maximized'] === 'boolean'
  );
}

export function validateWorkspace(value: unknown): { ok: true; value: Workspace } | { ok: false } {
  if (typeof value !== 'object' || value === null) return { ok: false };
  const w = value as Record<string, unknown>;
  if (
    typeof w['id'] !== 'string' ||
    typeof w['label'] !== 'string' ||
    !Array.isArray(w['slots']) ||
    !w['slots'].every(isSlot) ||
    typeof w['createdAt'] !== 'string' ||
    typeof w['updatedAt'] !== 'string' ||
    w['schemaVersion'] !== 1
  ) {
    return { ok: false };
  }
  return { ok: true, value: w as unknown as Workspace };
}

export function validateWorkspaceList(
  value: unknown,
): { ok: true; value: Workspace[] } | { ok: false; code: 'STORE_CORRUPT' } {
  if (!Array.isArray(value)) return { ok: false, code: 'STORE_CORRUPT' };
  const out: Workspace[] = [];
  for (const item of value) {
    const parsed = validateWorkspace(item);
    if (!parsed.ok) return { ok: false, code: 'STORE_CORRUPT' };
    out.push(parsed.value);
  }
  return { ok: true, value: out };
}

export function createWorkspaceStore(deps: WorkspaceStoreDeps): WorkspaceStore {
  const { fs, clock, logger, recovery, paths } = deps;
  const store: JsonStore<Workspace[]> = createJsonStore<Workspace[]>({
    name: 'workspaces',
    file: deps.encryption !== undefined ? paths.workspacesEncFile : paths.workspacesFile,
    dataDir: paths.dataDir,
    fs,
    clock,
    logger,
    recovery,
    parse: (input) => validateWorkspaceList(input),
    serialize: (workspaces) => workspaces,
    defaults: () => [],
    ...(deps.encryption !== undefined ? { encryption: deps.encryption } : {}),
    ...(deps.guardLocked !== undefined ? { lockedWhen: deps.guardLocked } : {}),
    // Workspaces have a canonical empty default; a missing file is a
    // first run, not corruption (deletion loses only saved layouts).
    hasOtherArtifacts: () => Promise.resolve(false),
  });

  return {
    list: () => store.load(),
    get: async (id) => {
      const found = (await store.load()).find((w) => w.id === id);
      if (found === undefined) throw new AppError('ACCOUNT_NOT_FOUND', 'workspace not found');
      return found;
    },
    add: (workspace) =>
      store.mutate((workspaces) => {
        if (workspaces.some((w) => w.id === workspace.id)) {
          throw new AppError('ACCOUNT_ID_DUPLICATE', 'workspace ID already exists');
        }
        return { next: [...workspaces, workspace], result: workspace };
      }),
    update: (id, patch) =>
      store.mutate((workspaces) => {
        const index = workspaces.findIndex((w) => w.id === id);
        if (index < 0) throw new AppError('ACCOUNT_NOT_FOUND', 'workspace not found');
        const current = workspaces[index] as Workspace;
        const next: Workspace = {
          ...current,
          ...(patch.label !== undefined ? { label: patch.label } : {}),
          ...(patch.slots !== undefined ? { slots: patch.slots } : {}),
          updatedAt: clock.nowIso(),
        };
        const all = [...workspaces];
        all[index] = next;
        return { next: all, result: next };
      }),
    saveAll: (workspaces) => store.save(workspaces),
    remove: (id) =>
      store.mutate((workspaces) => {
        if (!workspaces.some((w) => w.id === id)) {
          throw new AppError('ACCOUNT_NOT_FOUND', 'workspace not found');
        }
        return { next: workspaces.filter((w) => w.id !== id), result: undefined };
      }),
  };
}

export interface WorkspaceServiceDeps {
  store: () => WorkspaceStore;
  registry: WindowRegistry;
  getAccount: (id: string) => Promise<Account>;
  openAccount: (account: Account) => string;
  audit: AuditHook;
  clock: ClockPort;
  random: RandomSource;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export class WorkspaceService {
  constructor(private readonly deps: WorkspaceServiceDeps) {}

  list(): Promise<Workspace[]> {
    return this.deps.store().list();
  }

  async saveCurrent(label: string): Promise<Workspace> {
    const cleanLabel = label.trim();
    if (cleanLabel.length < 1 || cleanLabel.length > 80) {
      throw new AppError('ACCOUNT_LABEL_INVALID', 'workspace label is required');
    }
    const slots: WorkspaceSlot[] = [];
    for (const accountId of this.deps.registry.list()) {
      const win = this.deps.registry.get(accountId);
      if (win === undefined || win.isDestroyed()) continue;
      const bounds = win.getBounds();
      slots.push({
        accountId,
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        maximized: win.isMaximized(),
      });
    }
    if (slots.length === 0) throw new AppError('WORKSPACE_EMPTY');

    const now = this.deps.clock.nowIso();
    const idBytes = this.deps.random.bytes(8);
    const id = [...idBytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    const workspace: Workspace = {
      id,
      label: cleanLabel,
      slots,
      createdAt: now,
      updatedAt: now,
      schemaVersion: 1,
    };
    const saved = await this.deps.store().add(workspace);
    this.deps.audit.record('workspace.save', saved.id, { count: slots.length });
    return saved;
  }

  async open(id: string): Promise<WorkspaceOpenResult> {
    const workspace = await this.deps.store().get(id);
    const sleep = this.deps.sleep ?? defaultSleep;
    let opened = 0;
    let focused = 0;
    let skipped = 0;
    let first = true;
    for (const slot of workspace.slots) {
      let account: Account;
      try {
        account = await this.deps.getAccount(slot.accountId);
      } catch {
        skipped += 1;
        continue;
      }
      const existing = this.deps.registry.get(slot.accountId);
      if (existing !== undefined && !existing.isDestroyed()) {
        existing.focus();
        focused += 1;
        continue;
      }
      if (!first) await sleep(500);
      first = false;
      const withGeometry: Account = {
        ...account,
        windowState: {
          x: slot.x,
          y: slot.y,
          width: slot.width,
          height: slot.height,
          maximized: slot.maximized,
          zoomLevel: account.windowState?.zoomLevel ?? 0,
        },
      };
      this.deps.openAccount(withGeometry);
      opened += 1;
    }
    this.deps.audit.record('workspace.open', workspace.id, { count: opened + focused });
    return { opened, focused, skipped };
  }

  async update(id: string, patch: Partial<Pick<Workspace, 'label' | 'slots'>>): Promise<Workspace> {
    if (patch.slots !== undefined && !patch.slots.every(isSlot)) {
      throw new AppError('IPC_PAYLOAD_INVALID', 'workspace slots are invalid');
    }
    return this.deps.store().update(id, patch);
  }

  async remove(id: string): Promise<void> {
    await this.deps.store().remove(id);
    this.deps.audit.record('workspace.remove', id, {});
  }
}

