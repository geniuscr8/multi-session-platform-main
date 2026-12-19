import { ArrowLeft, Copy, RefreshCw, Trash2 } from 'lucide-preact';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../api.js';
import type { DiagnosticsSnapshot } from '../../../shared/types.js';

interface DiagnosticsPageProps {
  onBack: () => void;
  onOpenStorage: () => void;
}

function formatBytes(mb: number): string {
  return `${mb} MB`;
}

export function DiagnosticsPage({ onBack, onOpenStorage }: DiagnosticsPageProps) {
  const [snapshot, setSnapshot] = useState<DiagnosticsSnapshot | null>(null);
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [accountLabels, setAccountLabels] = useState<Map<string, string>>(new Map());
  const [message, setMessage] = useState<string | null>(null);

  async function load(): Promise<void> {
    try {
      setSnapshot(await api.diagnostics.snapshot());
    } catch {
      setMessage('Diagnostics unavailable (unlock the app and try again).');
    }
  }

  async function loadOpenSessions(): Promise<void> {
    const ids = await api.sessions.listOpen().catch(() => [] as string[]);
    setOpenIds(ids);
    const accounts = await api.accounts.list().catch(() => []);
    setAccountLabels(new Map(accounts.map((a) => [a.id, a.label] as const)));
  }

  useEffect(() => {
    void load();
    void loadOpenSessions();
    const timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 2000);
    return () => clearInterval(timer);
  }, []);

  async function copyReport(): Promise<void> {
    if (snapshot === null) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(snapshot, null, 2));
      setMessage('Report copied. It contains counts only — no labels, IDs, URLs, or emails.');
    } catch {
      setMessage('Could not copy the report.');
    }
  }

  async function closeSession(id: string): Promise<void> {
    await api.sessions.closeWindow(id).catch(() => undefined);
    await loadOpenSessions();
    await load();
  }

  return (
    <main class="settings-page diagnostics-page">
      <button type="button" class="btn btn-ghost" onClick={onBack}>
        <ArrowLeft size={15} aria-hidden="true" /> Back to accounts
      </button>
      <h1 class="settings-title">Diagnostics</h1>
      <div class="backup-actions">
        <button type="button" class="btn" onClick={() => void load()}>
          <RefreshCw size={14} aria-hidden="true" /> Refresh
        </button>
        <button type="button" class="btn btn-accent" disabled={snapshot === null} onClick={() => void copyReport()}>
          <Copy size={14} aria-hidden="true" /> Copy report
        </button>
        <button type="button" class="btn" onClick={onOpenStorage}>
          Storage &amp; integrity
        </button>
      </div>
      {message !== null ? <p class="muted">{message}</p> : null}
      {snapshot !== null ? (
        <>
          <section class="panel settings-section">
            <h2 class="panel-title">Application</h2>
            <ul class="storage-sizes">
              <li><span>Version</span><strong>{snapshot.version}</strong></li>
              <li><span>Electron / Node</span><strong>{snapshot.electron} / {snapshot.node}</strong></li>
              <li><span>Packaged</span><strong>{snapshot.packaged ? 'yes' : 'no'}</strong></li>
              <li><span>Uptime</span><strong>{snapshot.uptimeSeconds}s</strong></li>
            </ul>
          </section>
          <section class="panel settings-section">
            <h2 class="panel-title">Memory</h2>
            <ul class="storage-sizes">
              <li><span>Total</span><strong>{formatBytes(snapshot.memoryTotalMb)}</strong></li>
              {Object.entries(snapshot.memoryByType).map(([type, mb]) => (
                <li key={type}>
                  <span>{type}</span>
                  <strong>{formatBytes(mb)}</strong>
                </li>
              ))}
            </ul>
          </section>
          <section class="panel settings-section">
            <h2 class="panel-title">Sessions &amp; health</h2>
            <ul class="storage-sizes">
              <li><span>Accounts</span><strong>{snapshot.accountsCount}</strong></li>
              <li><span>Groups</span><strong>{snapshot.groupsCount}</strong></li>
              <li><span>Open sessions</span><strong>{snapshot.openSessions}</strong></li>
              <li><span>Partitions (orphans)</span><strong>{snapshot.partitions.count} ({snapshot.partitions.orphans})</strong></li>
              <li><span>Health last run</span><strong>{snapshot.health.lastRunAt ?? '—'}</strong></li>
              <li><span>Health next run</span><strong>{snapshot.health.nextRunAt ?? '—'}</strong></li>
            </ul>
            {openIds.length > 0 ? (
              <div class="open-sessions">
                <p class="panel-title">Open now</p>
                {openIds.map((id) => (
                  <div class="backup-row" key={id}>
                    <span>{accountLabels.get(id) ?? id}</span>
                    <button type="button" class="btn btn-sm btn-danger-text" onClick={() => void closeSession(id)}>
                      <Trash2 size={13} aria-hidden="true" /> Close
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </section>
          <section class="panel settings-section">
            <h2 class="panel-title">Stores, backups &amp; shortcuts</h2>
            <ul class="storage-status">
              {snapshot.stores.map((store) => (
                <li key={store.name}>
                  {store.name}: <strong>{store.status}</strong>
                </li>
              ))}
              <li>
                Backups: <strong>{snapshot.backups.count}</strong>
                {snapshot.backups.lastVerifiedAt !== null
                  ? ` · last verified ${new Date(snapshot.backups.lastVerifiedAt).toLocaleString()}`
                  : ''}
              </li>
              <li>
                Shortcuts:{' '}
                <strong>
                  {snapshot.hotkeys.bindings !== null
                    ? `${snapshot.hotkeys.bindings.openDashboard} / ${snapshot.hotkeys.bindings.openPalette}`
                    : 'none registered'}
                </strong>
              </li>
              <li>
                Ad-block lists: <strong>{snapshot.adblock.listsCached ? 'cached' : 'not downloaded'}</strong>
              </li>
              <li>
                Updates: <strong>{snapshot.update.status}</strong>
              </li>
            </ul>
            {snapshot.warnings.length > 0 ? (
              <ul class="form-error storage-warnings">
                {snapshot.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            ) : null}
          </section>
        </>
      ) : (
        <p class="muted">Loading diagnostics…</p>
      )}
    </main>
  );
}
