import type { ConfigStore } from '../../accounts/configStore.js';
import type { Config } from '../../../shared/types.js';
import { AppError } from '../../../shared/errors.js';
import { validateHotkeyPair, type HotkeyManager } from '../../system/hotkeys.js';
import type { AuditHook, HandleFn } from '../handler.js';

export interface SettingsChannelDeps {
  config: () => ConfigStore;
  audit: AuditHook;
  hotkeys?: HotkeyManager;
  onSettingsChanged?: (config: Config) => void;
}

export function registerSettingsChannels(handle: HandleFn, deps: SettingsChannelDeps): void {
  handle('settings:get', () => deps.config().get());
  handle('settings:set', async ({ patch }) => {
    let previousHotkeys: Config['hotkeys'] | null = null;
    if (patch.hotkeys !== undefined) {
      const current = await deps.config().get();
      previousHotkeys = current.hotkeys;
      const next = { ...current.hotkeys, ...patch.hotkeys };
      if (!validateHotkeyPair(next).ok) throw new AppError('CONFIG_VALUE_INVALID');
    }
    const config = await deps.config().set(patch);
    if (patch.hotkeys !== undefined && deps.hotkeys !== undefined && previousHotkeys !== null) {
      const result = deps.hotkeys.reregister(config.hotkeys);
      if (!result.ok) {
        await deps.config().set({ hotkeys: previousHotkeys });
        throw new AppError('CONFIG_VALUE_INVALID');
      }
    }
    deps.onSettingsChanged?.(config);
    // TODO(Phase 19): typed detail allowlist for settings.change.
    deps.audit.record('settings.change', null, { count: Object.keys(patch).length });
    return config;
  });
  handle('settings:reset', async () => {
    const config = await deps.config().reset();
    deps.onSettingsChanged?.(config);
    deps.hotkeys?.reregister(config.hotkeys);
    return config;
  });
}
