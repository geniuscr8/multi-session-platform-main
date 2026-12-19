import type { AccountsStore } from '../../accounts/store.js';
import type { Account } from '../../../shared/types.js';
import type { HandleFn } from '../handler.js';
import type { HealthService } from '../../sessions/health.js';
import type { BrowserToolsService } from '../../sessions/browserTools.js';
import type { WindowRegistry } from '../../windows/registry.js';

/** Session channels (plan Phase 7): list, clear, close; health in Phase 15. */
export interface SessionsChannelDeps {
  registry: WindowRegistry;
  accounts: () => AccountsStore;
  clearSession: (account: Account) => Promise<void>;
  closeWindow: (id: string) => Promise<void>;
  health: HealthService;
  browserTools: BrowserToolsService;
}

export function registerSessionsChannels(
  handle: HandleFn,
  deps: SessionsChannelDeps,
): void {
  handle('sessions:status', async ({ id }) => {
    const account = await deps.accounts().get(id);
    return { healthStatus: account.healthStatus, lastVerifiedAt: account.lastVerifiedAt };
  });
  handle('sessions:checkNow', async ({ id }) => {
    const account = await deps.accounts().get(id);
    return deps.health.checkAccount(account);
  });
  handle('sessions:clear', async ({ id }) => {
    const account = await deps.accounts().get(id);
    await deps.clearSession(account);
    await deps.accounts().update(id, { healthStatus: 'unknown' });
    return null;
  });
  handle('sessions:listOpen', () => deps.registry.list());
  handle('sessions:closeWindow', async ({ id }) => {
    await deps.closeWindow(id);
    return null;
  });
  handle('sessions:screenshot', async ({ id }) => {
    const account = await deps.accounts().get(id);
    return deps.browserTools.screenshot(account);
  });
  handle('sessions:extract', async ({ id }) => {
    const account = await deps.accounts().get(id);
    return deps.browserTools.extract(account);
  });
  handle('sessions:networkLog', async ({ id, limit }) => {
    const account = await deps.accounts().get(id);
    return deps.browserTools.networkLog(account, limit);
  });
  handle('sessions:networkClear', async ({ id }) => {
    const account = await deps.accounts().get(id);
    deps.browserTools.clearNetworkLog(account);
    return null;
  });
}
