interface SelectionBarProps {
  count: number;
  onOpenAll: () => void;
  onSaveAsTemplate: () => void;
  onClear: () => void;
}

export function SelectionBar({ count, onOpenAll, onSaveAsTemplate, onClear }: SelectionBarProps) {
  if (count === 0) return null;
  return (
    <div class="selection-bar" role="toolbar" aria-label="Selection actions">
      <span>
        {count} selected
      </span>
      <button type="button" class="btn btn-sm btn-accent" onClick={onOpenAll}>
        Open all
      </button>
      <button type="button" class="btn btn-sm" onClick={onSaveAsTemplate}>
        Save as template
      </button>
      <button type="button" class="btn btn-sm btn-ghost" onClick={onClear}>
        Clear
      </button>
    </div>
  );
}
