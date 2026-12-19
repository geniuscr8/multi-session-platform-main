import { ArrowLeft, RefreshCw, Trash2 } from 'lucide-preact';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../api.js';
import type { IntegrityReport } from '../../../shared/types.js';

interface StoragePageProps {
  onBack: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function StoragePage({ onBack }: StoragePageProps) {
  const [report, setReport] = useState<IntegrityReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function load(): Promise<void> {
    const loaded = await api.integrity.report();
    setReport(loaded);
  }

  async function runCheck(): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      setReport(await api.integrity.run());
    } catch {
      setMessage('Integrity check failed.');
    } finally {
      setBusy(false);
    }
  }

  async function cleanOrphans(): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      const result = await api.integrity.cleanOrphans();
      setMessage(
        result.deleted.length > 0
          ? `Deleted ${result.deleted.length} orphaned session folder(s).`
          : 'No orphaned sessions to clean.',
      );
      await load();
    } catch {
      setMessage('Cleanup is paused until you review the recent data-recovery report.');
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const orphans = report?.partitions.filter((p) => p.orphan) ?? [];

  return (
    <main class="settings-page">
      <button type="button" class="btn btn-ghost" onClick={onBack}>
        <ArrowLeft size={15} aria-hidden="true" /> Back to accounts
      </button>
      <h1 class="settings-title">Storage &amp; integrity</h1>
      <div class="backup-actions">
        <button type="button" class="btn btn-accent" onClick={() => void runCheck()} disabled={busy}>
          <RefreshCw size={14} aria-hidden="true" /> {busy ? 'Checking…' : 'Run integrity check'}
        </button>
        {report !== null && report.runAt !== null ? (
          <span class="muted">Last run {new Date(report.runAt).toLocaleString()}</span>
        ) : null}
      </div>
      {message !== null ? <p class="muted">{message}</p> : null}
      {report !== null ? (
        <>
          <section class="panel settings-section">
            <h2 class="panel-title">Sizes</h2>
            <ul class="storage-sizes">
              <li>
                <span>Encrypted stores</span>
                <strong>{formatBytes(report.sizes.storesBytes)}</strong>
              </li>
              <li>
                <span>Backups</span>
                <strong>{formatBytes(report.sizes.backupsBytes)}</strong>
              </li>
              <li>
                <span>Site sessions (partitions)</span>
                <strong>{formatBytes(report.sizes.partitionsBytes)}</strong>
              </li>
              <li>
                <span>Total</span>
                <strong>{formatBytes(report.sizes.totalBytes)}</strong>
              </li>
            </ul>
            <ul class="storage-status">
              {report.stores.map((store) => (
                <li key={store.store}>
                  {store.store}: <strong>{store.status}</strong>
                </li>
              ))}
            </ul>
            {report.warnings.length > 0 ? (
              <ul class="form-error storage-warnings">
                {report.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            ) : (
              <p class="muted">No warnings.</p>
            )}
          </section>
          <section class="panel settings-section">
            <h2 class="panel-title">Orphaned sessions ({orphans.length})</h2>
            {orphans.length === 0 ? (
              <p class="muted">No orphaned session folders.</p>
            ) : (
              <>
                <ul class="backup-list">
                  {orphans.map((partition) => (
                    <li key={partition.partitionKey} class="backup-row">
                      <span class="backup-kind">orphan</span>
                      <span class="muted">{formatBytes(partition.sizeBytes)}</span>
                    </li>
                  ))}
                </ul>
                <button type="button" class="btn btn-danger" disabled={busy} onClick={() => void cleanOrphans()}>
                  <Trash2 size={14} aria-hidden="true" /> Clean orphans
                </button>
              </>
            )}
          </section>
        </>
      ) : (
        <p class="muted">Run a check to see storage details.</p>
      )}
    </main>
  );
}
