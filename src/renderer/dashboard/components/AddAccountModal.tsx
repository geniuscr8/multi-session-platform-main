import { X } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { ApiError } from '../api.js';

export interface AddAccountValues {
  label: string;
  url: string;
  id?: string;
}

interface AddAccountModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (values: AddAccountValues) => Promise<void>;
}

const FOCUSABLE =
  'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])';

function trapFocus(event: KeyboardEvent, container: HTMLElement | null): void {
  if (event.key !== 'Tab' || container === null) return;
  const items = [...container.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !el.hasAttribute('disabled'),
  );
  const first = items[0];
  const last = items[items.length - 1];
  if (first === undefined || last === undefined) return;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

export function AddAccountModal({ open, onClose, onSubmit }: AddAccountModalProps) {
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [id, setId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setError(null);
      labelRef.current?.focus();
    }
  }, [open]);

  if (!open) return null;

  async function submit(event: Event): Promise<void> {
    event.preventDefault();
    const trimmedLabel = label.trim();
    const trimmedUrl = url.trim();
    if (trimmedLabel === '' || trimmedUrl === '') {
      setError('Enter a label and a URL.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        label: trimmedLabel,
        url: trimmedUrl,
        ...(id.trim() !== '' ? { id: id.trim() } : {}),
      });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not add account.');
    } finally {
      setSubmitting(false);
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape' && !submitting) {
      event.preventDefault();
      onClose();
      return;
    }
    trapFocus(event, dialogRef.current);
  }

  return (
    <div class="overlay">
      <div
        ref={dialogRef}
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-account-title"
        onKeyDown={onKeyDown}
      >
        <div class="modal-heading">
          <h2 id="add-account-title">Add account</h2>
          <button
            type="button"
            class="btn btn-icon"
            aria-label="Close"
            onClick={onClose}
            disabled={submitting}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={(event) => void submit(event)}>
          <label class="field">
            <span>Label</span>
            <input
              ref={labelRef}
              value={label}
              maxLength={80}
              required
              onInput={(event) => setLabel(event.currentTarget.value)}
            />
          </label>
          <label class="field">
            <span>URL</span>
            <input
              value={url}
              placeholder="https://mail.google.com"
              required
              onInput={(event) => setUrl(event.currentTarget.value)}
            />
          </label>
          <label class="field">
            <span>ID (optional)</span>
            <input
              value={id}
              placeholder="generated from the label"
              maxLength={60}
              onInput={(event) => setId(event.currentTarget.value)}
            />
          </label>
          {error !== null ? (
            <p role="alert" class="form-error">
              {error}
            </p>
          ) : null}
          <div class="modal-actions">
            <button type="button" class="btn" onClick={onClose} disabled={submitting}>
              Cancel
            </button>
            <button type="submit" class="btn btn-accent" disabled={submitting}>
              {submitting ? 'Adding…' : 'Add'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
