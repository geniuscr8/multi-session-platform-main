import { PlusCircle } from 'lucide-preact';

interface EmptyStateProps {
  onAdd: () => void;
}

export function EmptyState({ onAdd }: EmptyStateProps) {
  return (
    <section class="empty">
      <div class="empty-icon" aria-hidden="true">
        <PlusCircle size={26} />
      </div>
      <h2>No accounts yet</h2>
      <p class="muted">
        Add your first account to keep an isolated, persistent session for it.
      </p>
      <button type="button" class="btn btn-accent" onClick={onAdd}>
        Add account
      </button>
    </section>
  );
}
