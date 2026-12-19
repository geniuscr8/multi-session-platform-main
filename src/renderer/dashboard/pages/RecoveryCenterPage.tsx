import { ArrowLeft, LifeBuoy, RefreshCw, Trash2 } from 'lucide-preact';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../api.js';
import type { AuditRecord, BackupInfo, IntegrityReport } from '../../../shared/types.js';

interface RecoveryCenterPageProps {
  onBack: () => void;
  onOpenStorage: () => void;
  onOpenSettings: () => void;
}

const STORES = ['accounts', 'groups', 'config', 'workspaces', 'templates'] as const;

export function RecoveryCenterPage({ onBack, onOpenStorage, onOpenSettings }: RecoveryCenterPageProps) {
  const [crashes, setCrashes] = useState<AuditRecord[]>([]);
  const [heals, setHeals] = useState<AuditRecord[]>([]);
  const [report, setReport] = useState<IntegrityReport | null>(null);
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [resetPhrases, setResetPhrases] = useState<Record<string, string>>({});
  const [rollbackPasswords, setRollbackPasswords] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load(): Promise<void> {
    const [crashList, healList, integrity, backupList] = await Promise.all([
      api.audit.list({ types: ['crash.detected'] }).catch(() => null),
      api.audit.list({ types: ['store.healed', 'store.reset'] }).catch(() => null),
      api.integrity.report().catch(() => null),
      api.backup.list().catch(() => [] as BackupInfo[]),
    ]);
    if (crashList !== null) setCrashes(crashList.entries);
    if (healList !== null) setHeals(healList.entries);
    if (integrity !== null) setReport(integrity);
    setBackups(backupList);
  }

  useEffect(() => {
    void load();
  }, []);

  async function act(fn: () => Promise<void>): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch {
      setMessage('That recovery action failed.');
    } finally {
      setBusy(false);
      await load();
    }
  }

  const rollbackTargets = backups.filter(
    (b) => b.kind === 'pre-restore' || b.kind === 'pre-update' || b.kind === 'pre-rollback',
  );

  return (
    <main class="settings-page">
      <button type="button" class="btn btn-ghost" onClick={onBack}>
        <ArrowLeft size={15} aria-hidden="true" /> Back to accounts
      </button>
      <h1 class="settings-title">
        <LifeBuoy size={22} aria-hidden="true" /> Recovery center
      </h1>
      {message !== null ? <p class="muted">{message}</p> : null}

      <section class="panel settings-section">
        <h2 class="panel-title">Crash history</h2>
        {crashes.length === 0 ? (
          <p class="muted">No crashes detected.</p>
        ) : (
          <ul class="storage-status">
            {crashes.slice(0, 5).map((record) => (
              <li key={record.seq}>{new Date(record.at).toLocaleString()}</li>
            ))}
          </ul>
        )}
        <div class="backup-actions">
          <button
            type="button"
            class="btn"
            disabled={busy}
            onClick={() => void act(async () => {
              const result = await api.recovery.reopenLastSession({});
              setMessage(`Reopened ${result.opened} session(s).`);
            })}
          >
            Reopen last session
          </button>
        </div>
      </section>

      <section class="panel settings-section">
        <h2 class="panel-title">Heal history</h2>
        {heals.length === 0 ? (
          <p class="muted">No repairs recorded.</p>
        ) : (
          <ul class="storage-status">
            {heals.slice(0, 8).map((record) => (
              <li key={record.seq}>
                {new Date(record.at).toLocaleString()} — {record.type}
                {typeof record.detail['source'] === 'string' ? ` (${record.detail['source']})` : ''}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section class="panel settings-section">
        <h2 class="panel-title">Store repair</h2>
        <ul class="backup-list">
          {STORES.map((store) => {
            const status = report?.stores.find((s) => s.store === store)?.status ?? 'unknown';
            const phrase = resetPhrases[store] ?? '';
            return (
              <li key={store} class="backup-row">
                <span class="backup-kind">{store}</span>
                <span class="muted">{status}</span>
                <button
                  type="button"
                  class="btn btn-sm"
                  disabled={busy}
                  onClick={() => void act(async () => {
                    const result = await api.recovery.repairStore(store);
                    setMessage(
                      result.events.length > 0
                        ? `Repaired ${result.events.length} store(s).`
                        : 'All stores healthy.',
                    );
                  })}
                >
                  <RefreshCw size={13} aria-hidden="true" /> Recheck &amp; repair
                </button>
                <input
                  placeholder={`RESET ${store.toUpperCase()}`}
                  aria-label={`Type RESET ${store.toUpperCase()} to reset ${store}`}
                  value={phrase}
                  onInput={(e) =>
                    setResetPhrases({ ...resetPhrases, [store]: e.currentTarget.value })
                  }
                />
                <button
                  type="button"
                  class="btn btn-sm btn-danger-text"
                  disabled={busy || phrase !== `RESET ${store.toUpperCase()}`}
                  onClick={() => void act(async () => {
                    const result = await api.recovery.resetStore(store, phrase);
                    setMessage(`Store reset. A pre-reset backup was saved as ${result.backup}.`);
                    setResetPhrases({ ...resetPhrases, [store]: '' });
                  })}
                >
                  <Trash2 size={13} aria-hidden="true" /> Reset store
                </button>
              </li>
            );
          })}
        </ul>
        <p class="muted field-note">
          Recheck runs self-healing. Reset first writes a verified backup, then restores defaults
          for that store only.
        </p>
        <button type="button" class="btn" onClick={onOpenStorage}>
          Orphaned sessions &amp; cleanup…
        </button>
      </section>

      <section class="panel settings-section">
        <h2 class="panel-title">Rollback</h2>
        {rollbackTargets.length === 0 ? (
          <p class="muted">No pre-restore or pre-update backups yet.</p>
        ) : (
          <ul class="backup-list">
            {rollbackTargets.map((backup) => {
              const password = rollbackPasswords[backup.filename] ?? '';
              return (
                <li key={backup.filename} class="backup-row">
                  <span class="backup-kind">{backup.kind}</span>
                  <span class="backup-when">{new Date(backup.createdAt).toLocaleString()}</span>
                  {backup.kind === 'manual' || backup.kind === 'export' ? (
                    <input
                      type="password"
                      placeholder="Export password"
                      aria-label={`Password for ${backup.kind} backup`}
                      value={password}
                      onInput={(e) =>
                        setRollbackPasswords({ ...rollbackPasswords, [backup.filename]: e.currentTarget.value })
                      }
                    />
                  ) : null}
                  <button
                    type="button"
                    class="btn btn-sm btn-accent"
                    disabled={busy}
                    onClick={() => void act(async () => {
                      if (!window.confirm('Roll back to this backup? A pre-rollback backup is taken first.')) return;
                      const result = await api.recovery.rollback({
                        filename: backup.filename,
                        ...(password !== '' ? { password } : {}),
                      });
                      setMessage(`Rolled back. ${result.restoredAccounts} accounts restored — sign in again in each.`);
                    })}
                  >
                    Roll back
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section class="panel settings-section danger-zone">
        <h2 class="panel-title">Wipe all data</h2>
        <p class="muted field-note">Erase everything (logs are kept) from Settings → Advanced.</p>
        <button type="button" class="btn btn-danger" onClick={onOpenSettings}>
          Go to wipe…
        </button>
      </section>
    </main>
  );
}
