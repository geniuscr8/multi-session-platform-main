import { RefreshCw, Trash2, X } from 'lucide-preact';
import type { Account, NetworkEntry } from '../../../shared/types.js';

interface NetworkLogModalProps {
  account: Account;
  entries: NetworkEntry[];
  busy: boolean;
  onRefresh: () => void;
  onClear: () => void;
  onClose: () => void;
}

function statusClass(entry: NetworkEntry): string {
  if (entry.error !== null) return 'network-status failed';
  if (entry.statusCode !== null && entry.statusCode >= 400) return 'network-status error';
  return 'network-status ok';
}

export function NetworkLogModal({
  account,
  entries,
  busy,
  onRefresh,
  onClear,
  onClose,
}: NetworkLogModalProps) {
  const newestFirst = [...entries].reverse();
  return (
    <div
      class="overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        class="modal modal-wide network-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="network-title"
      >
        <div class="modal-heading">
          <h2 id="network-title">Network · {account.label}</h2>
          <div class="network-actions">
            <button type="button" class="btn btn-sm btn-ghost" onClick={onRefresh} disabled={busy}>
              <RefreshCw size={13} aria-hidden="true" /> Refresh
            </button>
            <button type="button" class="btn btn-sm btn-ghost" onClick={onClear}>
              <Trash2 size={13} aria-hidden="true" /> Clear
            </button>
            <button type="button" class="btn btn-icon btn-ghost" aria-label="Close" onClick={onClose}>
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
        {newestFirst.length === 0 ? (
          <p class="muted">
            No requests captured yet. Browse in the account window, then refresh.
          </p>
        ) : (
          <ul class="network-list" aria-label="Captured requests, newest first">
            {newestFirst.map((entry, index) => (
              <li class="network-entry" key={`${entry.at}-${index}-${entry.url}`}>
                <span class={statusClass(entry)}>
                  {entry.error !== null ? 'ERR' : (entry.statusCode ?? '…')}
                </span>
                <span class="network-method">{entry.method}</span>
                <span class="network-url" title={entry.url}>
                  {entry.url}
                </span>
                <span class="network-type">{entry.resourceType}</span>
                <span class="network-duration">
                  {entry.durationMs !== null ? `${entry.durationMs} ms` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
