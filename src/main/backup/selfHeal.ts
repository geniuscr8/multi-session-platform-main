import { defaultConfig, type HealEvent } from '../../shared/types.js';
import type { AuditHook } from '../ipc/handler.js';
import type { ClockPort, FileSystemPort, RandomSource } from '../platform/types.js';
import type { Logger } from '../system/logger.js';
import type { AppPaths } from '../system/paths.js';
import type { RecoveryRegistry } from '../accounts/recovery.js';
import { seedGroups } from '../accounts/groupStore.js';
import { mergeConfig } from '../accounts/configStore.js';
import {
  validateAccountList,
  validateConfig,
  validateGroupList,
} from '../accounts/validation.js';
import { validateTemplateList } from '../features/templates.js';
import { validateWorkspaceList } from '../features/workspaces.js';
import { KEY_IDS, type KeyId } from '../security/encryption.js';
import { readEncrypted, writeEncrypted } from '../security/envelope.js';
import type { BackupService } from './autoBackup.js';
import type { BackupPayload } from './bundle.js';

/**
 * Store self-healing (plan Phase 27): for each store, try primary →
 * `.bak.1` → `.bak.2` → `.bak.3` → latest automatic backup → defaults.
 * Every heal is reported and audited; healing is never silent.
 */
export type HealableStore = 'accounts' | 'groups' | 'config' | 'workspaces' | 'templates';

export interface StoreDescriptor {
  name: HealableStore;
  encFile: string;
  plainFile: string;
  keyId: KeyId;
  validateText(text: string): boolean;
  defaultsText(): string;
  sectionOf(payload: BackupPayload): unknown;
}

export function createStoreDescriptors(paths: AppPaths, clock: ClockPort): StoreDescriptor[] {
  const jsonOk =
    (validate: (input: unknown) => { ok: boolean }) =>
    (text: string): boolean => {
      try {
        return validate(JSON.parse(text) as unknown).ok;
      } catch {
        return false;
      }
    };

  return [
    {
      name: 'accounts',
      encFile: paths.accountsEncFile,
      plainFile: paths.accountsFile,
      keyId: KEY_IDS.accounts,
      validateText: jsonOk((v) => validateAccountList(v)),
      defaultsText: () => '[]\n',
      sectionOf: (p) => p.accounts,
    },
    {
      name: 'groups',
      encFile: paths.groupsEncFile,
      plainFile: paths.groupsFile,
      keyId: KEY_IDS.groups,
      validateText: jsonOk((v) => validateGroupList(v)),
      defaultsText: () => `${JSON.stringify(seedGroups(clock), null, 2)}\n`,
      sectionOf: (p) => p.groups,
    },
    {
      name: 'config',
      encFile: paths.configEncFile,
      plainFile: paths.configFile,
      keyId: KEY_IDS.config,
      validateText: jsonOk((v) => validateConfig(mergeConfig(v))),
      defaultsText: () => `${JSON.stringify(defaultConfig(), null, 2)}\n`,
      sectionOf: (p) => p.config,
    },
    {
      name: 'workspaces',
      encFile: paths.workspacesEncFile,
      plainFile: paths.workspacesFile,
      keyId: KEY_IDS.workspaces,
      validateText: jsonOk((v) => validateWorkspaceList(v)),
      defaultsText: () => '[]\n',
      sectionOf: () => [],
    },
    {
      name: 'templates',
      encFile: paths.templatesEncFile,
      plainFile: paths.templatesFile,
      keyId: KEY_IDS.templates,
      validateText: jsonOk((v) => validateTemplateList(v)),
      defaultsText: () => '[]\n',
      sectionOf: () => [],
    },
  ];
}

export interface SelfHealDeps {
  fs: FileSystemPort;
  random: RandomSource;
  clock: ClockPort;
  logger: Logger;
  paths: AppPaths;
  audit: AuditHook;
  recovery: RecoveryRegistry;
  backup: BackupService;
  descriptors: StoreDescriptor[];
  getKeyForStore: (store: HealableStore) => Uint8Array;
}

export interface HealReport {
  events: HealEvent[];
  at: string | null;
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export class SelfHealService {
  private report: HealReport = { events: [], at: null };

  constructor(private readonly deps: SelfHealDeps) {}

  get lastReport(): HealReport {
    return this.report;
  }

  hasUndismissedReport(): boolean {
    return this.report.events.length > 0;
  }

  dismissReport(): void {
    this.report = { events: [], at: null };
  }

  private async tryRead(
    file: string,
    descriptor: StoreDescriptor,
  ): Promise<string | null> {
    const { fs } = this.deps;
    if (!(await fs.exists(file))) return null;
    try {
      const key = this.deps.getKeyForStore(descriptor.name);
      const plaintext = await readEncrypted(file, descriptor.keyId, key, {
        fs,
        random: this.deps.random,
      });
      if (plaintext === null) return null;
      const text = decoder.decode(plaintext);
      return descriptor.validateText(text) ? text : null;
    } catch {
      return null;
    }
  }

  private async writeHealed(
    descriptor: StoreDescriptor,
    text: string,
  ): Promise<void> {
    const { fs, random } = this.deps;
    const key = this.deps.getKeyForStore(descriptor.name);
    if (await fs.exists(descriptor.encFile)) {
      const stamp = this.deps.clock.nowIso().replace(/[:.]/g, '-');
      await fs.rename(descriptor.encFile, `${descriptor.encFile}.corrupt.${stamp}`).catch(() => undefined);
    }
    await writeEncrypted(descriptor.encFile, descriptor.keyId, key, encoder.encode(text), {
      fs,
      random,
    });
  }

  /** Heal every store that needs it; returns the heal events. */
  async runHealing(): Promise<HealEvent[]> {
    const { backup, audit, clock, logger, recovery } = this.deps;
    const events: HealEvent[] = [];

    for (const descriptor of this.deps.descriptors) {
      const primary = await this.tryRead(descriptor.encFile, descriptor);
      if (primary !== null) continue;

      // A store that was never initialized is not corruption: first-run
      // initialization (recreateEncryptedStores) owns missing files.
      // Healing applies when the primary exists but is invalid, or when
      // backups exist that could restore a missing primary.
      const primaryExists = await this.deps.fs.exists(descriptor.encFile);
      let bakExists = false;
      for (let n = 1; n <= 3; n += 1) {
        if (await this.deps.fs.exists(`${descriptor.encFile}.bak.${n}`)) bakExists = true;
      }
      const anyBackup = (await backup.list().catch(() => [])).length > 0;
      if (!primaryExists && !bakExists && !anyBackup) continue;

      let healedText: string | null = null;
      let source: string | null = null;
      let dataLoss = false;

      for (let n = 1; n <= 3 && healedText === null; n += 1) {
        const candidate = await this.tryRead(`${descriptor.encFile}.bak.${n}`, descriptor);
        if (candidate !== null) {
          healedText = candidate;
          source = `.bak.${n}`;
        }
      }

      if (healedText === null) {
        try {
          const backups = (await backup.list()).filter(
            (b) => b.kind === 'auto' || b.kind === 'pre-restore' || b.kind === 'pre-update',
          );
          const latest = backups[0];
          if (latest !== undefined) {
            const { payload } = await backup.decryptFile(latest.filename);
            const section = descriptor.sectionOf(payload);
            const text = `${JSON.stringify(section, null, 2)}\n`;
            if (descriptor.validateText(text)) {
              healedText = text;
              source = 'backup';
              dataLoss = true;
            }
          }
        } catch {
          healedText = null;
        }
      }

      if (healedText === null) {
        healedText = descriptor.defaultsText();
        source = 'defaults';
        dataLoss = true;
      }

      await this.writeHealed(descriptor, healedText);
      const event: HealEvent = {
        store: descriptor.name,
        source: source ?? 'defaults',
        dataLoss,
        at: clock.nowIso(),
      };
      events.push(event);
      recovery.clear(descriptor.name);
      if (event.source === 'defaults') {
        audit.record('store.reset', null, { source: event.source });
      } else {
        audit.record('store.healed', null, { source: event.source });
      }
      logger.warn('store.heal', 'store healed', {
        store: descriptor.name,
        source: event.source,
        dataLoss,
      });
    }

    if (events.length > 0) {
      this.report = { events, at: clock.nowIso() };
    }
    return events;
  }
}

