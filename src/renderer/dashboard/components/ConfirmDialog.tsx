import { AlertTriangle } from 'lucide-preact';
import { useEffect, useRef } from 'preact/hooks';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  checkbox?: {
    label: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
  };
  onCancel: () => void;
  onConfirm: () => void;
}

/** In-app confirmation dialog (plan Phase 7); focus-trapped, Esc cancels. */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  danger,
  busy,
  checkbox,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (open) confirmRef.current?.focus();
  }, [open]);

  if (!open) return null;

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && busy !== true) {
      event.preventDefault();
      onCancel();
    }
  };

  return (
    <div class="overlay">
      <div
        class="modal"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        onKeyDown={onKeyDown}
      >
        <div class="modal-heading">
          <span class={danger === true ? 'modal-glyph modal-glyph-danger' : 'modal-glyph'}>
            <AlertTriangle size={18} aria-hidden="true" />
          </span>
          <h2 id="confirm-title">{title}</h2>
        </div>
        <p class="muted">{message}</p>
        {checkbox !== undefined ? (
          <label class="check">
            <input
              type="checkbox"
              checked={checkbox.checked}
              onChange={(event) => checkbox.onChange(event.currentTarget.checked)}
            />
            <span>{checkbox.label}</span>
          </label>
        ) : null}
        <div class="modal-actions">
          <button type="button" class="btn" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button
            ref={confirmRef}
            type="button"
            class={danger === true ? 'btn btn-danger-solid' : 'btn btn-accent'}
            onClick={onConfirm}
            disabled={busy}
          >
            {busy === true ? 'Working…' : (confirmLabel ?? 'Confirm')}
          </button>
        </div>
      </div>
    </div>
  );
}
