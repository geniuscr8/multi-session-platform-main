import { useState } from 'preact/hooks';
import type { WorkspaceSlot } from '../../../shared/types.js';

interface RecoveryPromptProps {
  entries: WorkspaceSlot[];
  accountLabels: Map<string, string>;
  busy: boolean;
  onReopenAll: () => void;
  onReopenSelected: (ids: string[]) => void;
  onIgnore: () => void;
}

/** Crash recovery prompt (plan Phase 26): reopen all / choose / ignore. */
export function RecoveryPrompt({
  entries,
  accountLabels,
  busy,
  onReopenAll,
  onReopenSelected,
  onIgnore,
}: RecoveryPromptProps) {
  const [choosing, setChoosing] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(entries.map((e) => e.accountId)),
  );

  function toggle(id: string): void {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  }

  return (
    <div class="overlay">
      <div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="recovery-title">
        <h2 id="recovery-title">The app closed unexpectedly</h2>
        <p class="muted">Reopen the sessions that were open?</p>
        {choosing ? (
          <div class="recovery-choose">
            {entries.map((entry) => (
              <label class="check" key={entry.accountId}>
                <input
                  type="checkbox"
                  checked={selected.has(entry.accountId)}
                  onChange={() => toggle(entry.accountId)}
                />
                <span>{accountLabels.get(entry.accountId) ?? entry.accountId}</span>
              </label>
            ))}
          </div>
        ) : null}
        <div class="modal-actions">
          <button type="button" class="btn" onClick={onIgnore} disabled={busy}>
            Ignore
          </button>
          {!choosing ? (
            <button type="button" class="btn" onClick={() => setChoosing(true)} disabled={busy}>
              Choose…
            </button>
          ) : null}
          {choosing ? (
            <button
              type="button"
              class="btn btn-accent"
              disabled={busy || selected.size === 0}
              onClick={() => onReopenSelected([...selected])}
            >
              {busy ? 'Reopening…' : `Reopen selected (${selected.size})`}
            </button>
          ) : (
            <button type="button" class="btn btn-accent" onClick={onReopenAll} disabled={busy}>
              {busy ? 'Reopening…' : 'Reopen all'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
