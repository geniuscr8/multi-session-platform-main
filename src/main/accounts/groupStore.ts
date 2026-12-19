import type { ClockPort, FileSystemPort } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import { validateGroup, validateGroupList } from './validation.js';
import type { RecoveryRegistry } from './recovery.js';
import { createJsonStore, type JsonStore, type StoreEncryption } from './store.js';
import { AppError } from '../../shared/errors.js';
import type { Group } from '../../shared/types.js';

/** Group store (plan §7.3/Phase 3): seeded defaults, same recovery rules. */
export interface GroupStoreDeps {
  fs: FileSystemPort;
  clock: ClockPort;
  logger: Logger;
  recovery: RecoveryRegistry;
  paths: AppPaths;
  /** When set (post-unlock), persist to groups.enc instead of groups.json. */
  encryption?: StoreEncryption;
  guardLocked?: () => boolean;
}

export interface GroupPatch {
  label?: string;
  color?: string;
}

export interface GroupStore {
  list(): Promise<Group[]>;
  add(input: { id: string; label: string; color: string }): Promise<Group>;
  update(id: string, patch: GroupPatch): Promise<Group>;
  remove(id: string): Promise<void>;
  resetToDefaults(): Promise<Group[]>;
  /** Replace the full group list (restore paths). */
  saveAll(groups: Group[]): Promise<void>;
}

const SEED_GROUPS: ReadonlyArray<{ id: string; label: string; color: string }> = [
  { id: 'work', label: 'Work', color: '#4f8cff' },
  { id: 'personal', label: 'Personal', color: '#8b5cf6' },
  { id: 'social', label: 'Social', color: '#10b981' },
  { id: 'finance', label: 'Finance', color: '#f59e0b' },
];

export function seedGroups(clock: ClockPort): Group[] {
  const createdAt = clock.nowIso();
  return SEED_GROUPS.map((g, index) => ({
    id: g.id,
    label: g.label,
    color: g.color,
    sortOrder: index,
    createdAt,
    schemaVersion: 1 as const,
  }));
}

export function createGroupStore(deps: GroupStoreDeps): GroupStore {
  const { fs, clock, logger, recovery, paths } = deps;
  const store: JsonStore<Group[]> = createJsonStore<Group[]>({
    name: 'groups',
    file: deps.encryption !== undefined ? paths.groupsEncFile : paths.groupsFile,
    dataDir: paths.dataDir,
    fs,
    clock,
    logger,
    recovery,
    parse: (input) => validateGroupList(input),
    serialize: (groups) => groups,
    defaults: () => seedGroups(clock),
    persistDefaultsOnFirstRun: true,
    ...(deps.encryption !== undefined ? { encryption: deps.encryption } : {}),
    ...(deps.guardLocked !== undefined ? { lockedWhen: deps.guardLocked } : {}),
    // Groups have canonical seeded defaults: a missing groups file is a
    // first-run seed regardless of load order (a deleted groups.enc
    // reseeds; .bak recovery still applies first when backups exist).
    hasOtherArtifacts: () => Promise.resolve(false),
  });

  return {
    list: () => store.load(),
    add: (input) =>
      store.mutate((groups) => {
        if (groups.some((g) => g.id === input.id)) {
          throw new AppError('GROUP_ID_INVALID', 'group ID already exists');
        }
        const candidate: Group = {
          id: input.id,
          label: input.label,
          color: input.color,
          sortOrder: groups.length,
          createdAt: clock.nowIso(),
          schemaVersion: 1,
        };
        const check = validateGroup(candidate);
        if (!check.ok) throw new AppError(check.code);
        return { next: [...groups, check.value], result: check.value };
      }),
    update: (id, patch) =>
      store.mutate((groups) => {
        const index = groups.findIndex((g) => g.id === id);
        if (index < 0) throw new AppError('GROUP_ID_INVALID', 'group not found');
        const current = groups[index] as Group;
        const candidate: Group = {
          ...current,
          ...(patch.label !== undefined ? { label: patch.label } : {}),
          ...(patch.color !== undefined ? { color: patch.color } : {}),
        };
        const check = validateGroup(candidate);
        if (!check.ok) throw new AppError(check.code);
        const next = [...groups];
        next[index] = check.value;
        return { next, result: check.value };
      }),
    remove: (id) =>
      store.mutate((groups) => {
        if (!groups.some((g) => g.id === id)) throw new AppError('GROUP_ID_INVALID', 'group not found');
        return { next: groups.filter((g) => g.id !== id), result: undefined };
      }),
    resetToDefaults: () => store.mutate(() => {
      const seeded = seedGroups(clock);
      return { next: seeded, result: seeded };
    }),
    saveAll: (groups) => store.save(groups),
  };
}
