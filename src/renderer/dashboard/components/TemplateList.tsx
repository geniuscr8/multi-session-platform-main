import { Play, Trash2 } from 'lucide-preact';
import type { Template } from '../../../shared/types.js';

interface TemplateListProps {
  templates: Template[];
  onApply: (template: Template) => void;
  onDelete: (template: Template) => void;
}

export function TemplateList({ templates, onApply, onDelete }: TemplateListProps) {
  if (templates.length === 0) return null;
  return (
    <div class="workspace-section">
      <p class="sidebar-heading">
        Templates <span class="sidebar-count">{templates.length}</span>
      </p>
      {templates.map((template) => (
        <div class="sidebar-group-row" key={template.id}>
          <button
            type="button"
            class="sidebar-item"
            title={`Apply template ${template.label}`}
            onClick={() => onApply(template)}
          >
            <Play size={14} aria-hidden="true" />
            <span>{template.label}</span>
            <span class="sidebar-count">{template.accountIds.length}</span>
          </button>
          <button
            type="button"
            class="btn btn-icon btn-ghost"
            aria-label={`Delete template ${template.label}`}
            onClick={() => onDelete(template)}
          >
            <Trash2 size={13} aria-hidden="true" />
          </button>
        </div>
      ))}
    </div>
  );
}
