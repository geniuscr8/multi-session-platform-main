import type { GroupStore } from '../../accounts/groupStore.js';
import type { HandleFn } from '../handler.js';

export interface GroupsChannelDeps {
  groups: () => GroupStore;
}

export function registerGroupsChannels(handle: HandleFn, deps: GroupsChannelDeps): void {
  handle('groups:list', () => deps.groups().list());
  handle('groups:add', (input) => deps.groups().add(input));
  handle('groups:update', ({ id, patch }) => deps.groups().update(id, patch));
  handle('groups:remove', async ({ id }) => {
    // TODO(Phase 10): move members to ungrouped and toast the confirmation.
    await deps.groups().remove(id);
    return null;
  });
}
