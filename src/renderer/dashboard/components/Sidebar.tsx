import {
  ChevronLeft,
  ChevronRight,
  HardDrive,
  LayoutGrid,
  LifeBuoy,
  MoreHorizontal,
  Pin,
  Plus,
  ScrollText,
  Settings2,
  Stethoscope,
} from 'lucide-preact';
import { useState } from 'preact/hooks';
import type { Group, Template, Workspace } from '../../../shared/types.js';
import { WorkspaceList } from './WorkspaceList.js';
import { TemplateList } from './TemplateList.js';
import type { GroupFilter } from '../dashboardData.js';
import type { Route } from '../router.js';

interface SidebarProps {
  route: Route;
  onNavigate: (route: Route) => void;
  groups: Group[];
  counts: Map<string, number>;
  totalCount: number;
  pinnedCount: number;
  selected: GroupFilter;
  collapsed: boolean;
  onSelect: (filter: GroupFilter) => void;
  onToggleCollapsed: () => void;
  onAddGroup: (input: { id: string; label: string; color: string }) => Promise<void>;
  onRenameGroup: (id: string, label: string) => Promise<void>;
  onRecolorGroup: (id: string, color: string) => Promise<void>;
  onDeleteGroup: (id: string) => Promise<void>;
  workspaces: Workspace[];
  onSaveWorkspace: () => void;
  onOpenWorkspace: (workspace: Workspace) => void;
  onRenameWorkspace: (workspace: Workspace) => void;
  onDeleteWorkspace: (workspace: Workspace) => void;
  templates: Template[];
  onApplyTemplate: (template: Template) => void;
  onDeleteTemplate: (template: Template) => void;
}

const PRIMARY_NAV: ReadonlyArray<{ route: Route; label: string; icon: typeof LayoutGrid }> = [
  { route: 'dashboard', label: 'Accounts', icon: LayoutGrid },
  { route: 'recovery', label: 'Recovery', icon: LifeBuoy },
  { route: 'audit', label: 'Audit log', icon: ScrollText },
  { route: 'storage', label: 'Storage', icon: HardDrive },
  { route: 'diagnostics', label: 'Diagnostics', icon: Stethoscope },
];

function slugify(label: string): string {
  const slug = label
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return slug === '' ? 'group' : slug;
}

export function Sidebar(props: SidebarProps) {
  const [menuOpenFor, setMenuOpenFor] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newLabel, setNewLabel] = useState('');
  const [newColor, setNewColor] = useState('#6c8cff');
  const [renameText, setRenameText] = useState('');

  const itemClass = (filter: GroupFilter): string =>
    props.selected === filter ? 'sidebar-item active' : 'sidebar-item';

  const navClass = (target: Route): string =>
    props.route === target ? 'sidebar-item active' : 'sidebar-item';

  async function submitAddGroup(event: Event): Promise<void> {
    event.preventDefault();
    const label = newLabel.trim();
    if (label === '') return;
    await props.onAddGroup({ id: slugify(label), label, color: newColor });
    setNewLabel('');
    setAdding(false);
  }

  return (
    <aside class={props.collapsed ? 'sidebar collapsed' : 'sidebar'} aria-label="Navigation sidebar">
      <div class="sidebar-brand">
        <div class="brand-mark" aria-hidden="true">
          <span />
        </div>
        {!props.collapsed ? (
          <div class="brand-text">
            <strong>Multi-Session</strong>
            <span>Platform</span>
          </div>
        ) : null}
      </div>

      <nav class="sidebar-nav" aria-label="Primary">
        {PRIMARY_NAV.map(({ route, label, icon: Icon }) => (
          <button
            key={route}
            type="button"
            class={navClass(route)}
            title={props.collapsed ? label : undefined}
            aria-current={props.route === route ? 'page' : undefined}
            onClick={() => props.onNavigate(route)}
          >
            <Icon size={16} aria-hidden="true" />
            {!props.collapsed ? <span class="sidebar-label">{label}</span> : null}
          </button>
        ))}
      </nav>

      <div class="sidebar-scroll">
        <p class="sidebar-heading">Accounts</p>
        <button type="button" class={itemClass(null)} onClick={() => props.onSelect(null)}>
          <LayoutGrid size={15} aria-hidden="true" />
          {!props.collapsed ? (
            <>
              <span>All accounts</span>
              <span class="sidebar-count">{props.totalCount}</span>
            </>
          ) : null}
        </button>
        <button type="button" class={itemClass('pinned')} onClick={() => props.onSelect('pinned')}>
          <Pin size={15} aria-hidden="true" />
          {!props.collapsed ? (
            <>
              <span>Pinned</span>
              <span class="sidebar-count">{props.pinnedCount}</span>
            </>
          ) : null}
        </button>

        {!props.collapsed ? <p class="sidebar-heading">Groups</p> : null}
        {props.groups.map((group) => (
          <div class="sidebar-group-row" key={group.id}>
            <button
              type="button"
              class={itemClass(group.id)}
              onClick={() => props.onSelect(group.id)}
            >
              <span class="group-dot" style={{ background: group.color }} aria-hidden="true" />
              {!props.collapsed ? (
                <>
                  <span>{group.label}</span>
                  <span class="sidebar-count">{props.counts.get(group.id) ?? 0}</span>
                </>
              ) : null}
            </button>
            {!props.collapsed ? (
              <button
                type="button"
                class="btn btn-icon btn-ghost"
                aria-label={`Group options for ${group.label}`}
                onClick={() => {
                  setRenameText(group.label);
                  setMenuOpenFor(menuOpenFor === group.id ? null : group.id);
                }}
              >
                <MoreHorizontal size={15} aria-hidden="true" />
              </button>
            ) : null}
            {menuOpenFor === group.id && !props.collapsed ? (
              <div class="group-menu">
                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void props
                      .onRenameGroup(group.id, renameText.trim())
                      .then(() => setMenuOpenFor(null));
                  }}
                >
                  <input
                    aria-label="Group name"
                    value={renameText}
                    onInput={(e) => setRenameText(e.currentTarget.value)}
                  />
                  <button type="submit" class="btn btn-sm">
                    Rename
                  </button>
                </form>
                <label class="group-color-row">
                  <span>Color</span>
                  <input
                    type="color"
                    value={group.color}
                    onChange={(e) => void props.onRecolorGroup(group.id, e.currentTarget.value)}
                  />
                </label>
                <button
                  type="button"
                  class="btn btn-sm btn-danger-text"
                  onClick={() => {
                    setMenuOpenFor(null);
                    void props.onDeleteGroup(group.id);
                  }}
                >
                  Delete group
                </button>
              </div>
            ) : null}
          </div>
        ))}
        {!props.collapsed ? (
          <WorkspaceList
            workspaces={props.workspaces}
            onSaveCurrent={props.onSaveWorkspace}
            onOpen={props.onOpenWorkspace}
            onRename={props.onRenameWorkspace}
            onDelete={props.onDeleteWorkspace}
          />
        ) : null}
        {!props.collapsed ? (
          <TemplateList
            templates={props.templates}
            onApply={props.onApplyTemplate}
            onDelete={props.onDeleteTemplate}
          />
        ) : null}
        {!props.collapsed ? (
          adding ? (
            <form class="sidebar-add" onSubmit={(event) => void submitAddGroup(event)}>
              <input
                aria-label="New group name"
                placeholder="Group name"
                value={newLabel}
                onInput={(e) => setNewLabel(e.currentTarget.value)}
              />
              <input
                type="color"
                aria-label="Group color"
                value={newColor}
                onInput={(e) => setNewColor(e.currentTarget.value)}
              />
              <button type="submit" class="btn btn-sm btn-accent">
                Add
              </button>
            </form>
          ) : (
            <button type="button" class="btn btn-ghost sidebar-add-btn" onClick={() => setAdding(true)}>
              <Plus size={15} aria-hidden="true" /> Add group
            </button>
          )
        ) : null}
      </div>

      <div class="sidebar-foot">
        <button
          type="button"
          class={navClass('settings')}
          title={props.collapsed ? 'Settings' : undefined}
          aria-current={props.route === 'settings' ? 'page' : undefined}
          onClick={() => props.onNavigate('settings')}
        >
          <Settings2 size={16} aria-hidden="true" />
          {!props.collapsed ? <span class="sidebar-label">Settings</span> : null}
        </button>
        <button
          type="button"
          class="btn btn-icon btn-ghost sidebar-collapse"
          aria-label={props.collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          onClick={props.onToggleCollapsed}
        >
          {props.collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
        </button>
      </div>
    </aside>
  );
}
