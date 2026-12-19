import type { HealEvent } from '../../../shared/types.js';

interface HealReportModalProps {
  events: HealEvent[];
  dataLoss: boolean;
  onDismiss: () => void;
}

export function HealReportModal({ events, dataLoss, onDismiss }: HealReportModalProps) {
  return (
    <div class="overlay">
      <div class="modal" role="alertdialog" aria-modal="true" aria-labelledby="heal-title">
        <h2 id="heal-title">Some saved data was repaired</h2>
        {dataLoss ? (
          <p class="form-error">
            Some data could not be recovered and was reset to defaults. Review your accounts before
            relying on them, and consider restoring from a backup.
          </p>
        ) : (
          <p class="muted">Corrupt stores were repaired from backup copies:</p>
        )}
        <ul class="heal-list">
          {events.map((event, index) => (
            <li key={index}>
              <strong>{event.store}</strong> restored from {event.source}
              {event.dataLoss ? ' (data loss)' : ''}
            </li>
          ))}
        </ul>
        <div class="modal-actions">
          <button type="button" class="btn btn-accent" onClick={onDismiss}>
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
