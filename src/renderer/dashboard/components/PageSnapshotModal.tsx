import { Copy, X } from 'lucide-preact';
import type { Account, PageSnapshot } from '../../../shared/types.js';

interface PageSnapshotModalProps {
  account: Account;
  snapshot: PageSnapshot;
  onCopy: () => void;
  onClose: () => void;
}

export function PageSnapshotModal({ account, snapshot, onCopy, onClose }: PageSnapshotModalProps) {
  const metaKeys = Object.keys(snapshot.meta);
  return (
    <div
      class="overlay"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        class="modal modal-wide snapshot-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="snapshot-title"
      >
        <div class="modal-heading">
          <h2 id="snapshot-title">Page content · {account.label}</h2>
          <div class="network-actions">
            <button type="button" class="btn btn-sm btn-ghost" onClick={onCopy}>
              <Copy size={13} aria-hidden="true" /> Copy text
            </button>
            <button type="button" class="btn btn-icon btn-ghost" aria-label="Close" onClick={onClose}>
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
        <dl class="snapshot-meta">
          <dt>Title</dt>
          <dd>{snapshot.title || '—'}</dd>
          <dt>URL</dt>
          <dd class="snapshot-url">{snapshot.url}</dd>
          <dt>Stats</dt>
          <dd>
            {snapshot.text.length.toLocaleString()} chars · {snapshot.links.length} links ·{' '}
            {metaKeys.length} meta tags
          </dd>
        </dl>
        <pre class="snapshot-text" tabIndex={0} aria-label="Extracted page text">
          {snapshot.text || '(no text content)'}
        </pre>
      </div>
    </div>
  );
}
