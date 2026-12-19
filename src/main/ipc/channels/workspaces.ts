import type { WorkspaceService } from '../../features/workspaces.js';
import type { HandleFn } from '../handler.js';

/** Workspace channels (plan Phase 21). */
export function registerWorkspacesChannels(
  handle: HandleFn,
  deps: { workspaces: WorkspaceService },
): void {
  handle('workspaces:list', () => deps.workspaces.list());
  handle('workspaces:save', ({ label }) => deps.workspaces.saveCurrent(label));
  handle('workspaces:open', ({ id }) => deps.workspaces.open(id));
  handle('workspaces:update', ({ id, patch }) => deps.workspaces.update(id, patch));
  handle('workspaces:remove', async ({ id }) => {
    await deps.workspaces.remove(id);
    return null;
  });
}
