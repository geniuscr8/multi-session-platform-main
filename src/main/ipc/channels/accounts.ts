import { AppError } from '../../../shared/errors.js';
import type { AccountsStore } from '../../accounts/store.js';
import type { Account, BulkOpenResult } from '../../../shared/types.js';
import type { AuditHook, HandleFn } from '../handler.js';

export interface AccountsChannelDeps {
  accounts: () => AccountsStore;
  audit: AuditHook;
  openAccount: (account: Account) => string;
  removeAccount: (account: Account, removePartition: boolean) => Promise<void>;
  copyEmail: (email: string) => Promise<void>;
  openExternal: (url: string) => Promise<void>;
  openMany: (ids: string[]) => Promise<BulkOpenResult>;
  onAccountsChanged?: () => void;
}

export function registerAccountsChannels(
  handle: HandleFn,
  deps: AccountsChannelDeps,
): void {
  handle('accounts:list', () => deps.accounts().list());
  handle('accounts:get', ({ id }) => deps.accounts().get(id));
  handle('accounts:add', async (input) => {
    const account = await deps.accounts().add(input);
    deps.audit.record('account.add', account.id, {});
    deps.onAccountsChanged?.();
    return account;
  });
  handle('accounts:update', async ({ id, patch }) => {
    const updated = await deps.accounts().update(id, patch);
    deps.onAccountsChanged?.();
    return updated;
  });
  handle('accounts:remove', async ({ id, removePartition }) => {
    const account = await deps.accounts().get(id);
    await deps.removeAccount(account, removePartition ?? false);
    return null;
  });
  handle('accounts:reorder', async ({ ids }) => {
    await deps.accounts().reorder(ids);
    deps.onAccountsChanged?.();
    return null;
  });
  handle('accounts:open', async ({ id }) => {
    const account = await deps.accounts().get(id);
    return { windowId: deps.openAccount(account) };
  });
  handle('accounts:openMany', async ({ ids }) => {
    const result = await deps.openMany(ids);
    deps.audit.record('accounts.bulkOpen', null, { count: result.opened + result.focused });
    return result;
  });
  handle('accounts:openExternal', async ({ id }) => {
    const account = await deps.accounts().get(id);
    await deps.openExternal(account.url);
    return null;
  });
  handle('accounts:copyEmail', async ({ id }) => {
    const account = await deps.accounts().get(id);
    if (account.email === null) {
      throw new AppError('ACCOUNT_EMAIL_INVALID', 'no email saved for this account');
    }
    await deps.copyEmail(account.email);
    return null;
  });
}
