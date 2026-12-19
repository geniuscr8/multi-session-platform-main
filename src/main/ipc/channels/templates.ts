import type { TemplateService } from '../../features/templates.js';
import type { HandleFn } from '../handler.js';

/** Template channels (plan Phase 22). */
export function registerTemplatesChannels(
  handle: HandleFn,
  deps: { templates: TemplateService },
): void {
  handle('templates:list', () => deps.templates.list());
  handle('templates:add', ({ label, accountIds, staggerMs }) =>
    deps.templates.save(label, accountIds, staggerMs ?? 500),
  );
  handle('templates:update', ({ id, patch }) => deps.templates.update(id, patch));
  handle('templates:remove', async ({ id }) => {
    await deps.templates.remove(id);
    return null;
  });
  handle('templates:apply', ({ id }) => deps.templates.apply(id));
}
