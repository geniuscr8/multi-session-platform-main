import { Pencil, Play, Plus, Trash2 } from 'lucide-preact';
import type { Workspace } from '../../../shared/types.js';

interface WorkspaceListProps {
  workspaces: Workspace[];
  onSaveCurrent: () => void;
  onOpen: (workspace: Workspace) => void;
  onRename: (workspace: Workspace) => void;
  onDelete: (workspace: Workspace) => void;
}

export function WorkspaceList({
  workspaces,
  onSaveCurrent,
  onOpen,
  onRename,
  onDelete,
}: WorkspaceListProps) {
  return (
    <div class="workspace-section">
      <p class="sidebar-heading">
        Workspaces <span class="sidebar-count">{workspaces.length}</span>
      </p>
      {workspaces.map((workspace) => (
        <div class="sidebar-group-row" key={workspace.id}>
          <button
            type="button"
            class="sidebar-item"
            title={`Open workspace ${workspace.label}`}
            onClick={() => onOpen(workspace)}
          >
            <Play size={14} aria-hidden="true" />
            <span>{workspace.label}</span>
            <span class="sidebar-count">{workspace.slots.length}</span>
          </button>
          <button
            type="button"
            class="btn btn-icon btn-ghost"
            aria-label={`Rename workspace ${workspace.label}`}
            onClick={() => onRename(workspace)}
          >
            <Pencil size={13} aria-hidden="true" />
          </button>
          <button
            type="button"
            class="btn btn-icon btn-ghost"
            aria-label={`Delete workspace ${workspace.label}`}
            onClick={() => onDelete(workspace)}
          >
            <Trash2 size={13} aria-hidden="true" />
          </button>
        </div>
      ))}
      <button type="button" class="btn btn-ghost sidebar-add-btn" onClick={onSaveCurrent}>
        <Plus size={15} aria-hidden="true" /> Save current windows
      </button>
    </div>
  );
}
