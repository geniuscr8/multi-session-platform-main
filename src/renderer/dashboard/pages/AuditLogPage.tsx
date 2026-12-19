import { ArrowLeft, RefreshCw } from 'lucide-preact';
import { useEffect, useState } from 'preact/hooks';
import { api } from '../api.js';
import { AUDIT_EVENT_TYPES, type AuditRecord } from '../../../shared/types.js';

type Range = 'today' | '7d' | '30d' | 'all';

interface AuditLogPageProps {
  onBack: () => void;
}

export function AuditLogPage({ onBack }: AuditLogPageProps) {
  const [entries, setEntries] = useState<AuditRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [range, setRange] = useState<Range>('all');
  const [typeFilter, setTypeFilter] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [exportPassword, setExportPassword] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [verifySummary, setVerifySummary] = useState<string | null>(null);

  async function load(): Promise<void> {
    setLoading(true);
    setError(null);
    try {
      const result = await api.audit.list({
        range,
        ...(typeFilter !== '' ? { types: [typeFilter] } : {}),
        ...(subjectId.trim() !== '' ? { subjectId: subjectId.trim() } : {}),
        page,
      });
      setEntries(result.entries);
      setTotal(result.total);
    } catch {
      setError('Could not load the audit log. Unlock the app and try again.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [range, typeFilter, subjectId, page]);

  const pageCount = Math.max(1, Math.ceil(total / 100));

  return (
    <main class="settings-page audit-page">
      <button type="button" class="btn btn-ghost" onClick={onBack}>
        <ArrowLeft size={15} aria-hidden="true" /> Back to accounts
      </button>
      <h1 class="settings-title">Audit log</h1>
      <div class="backup-actions">
        <input
          type="password"
          placeholder="Export password (12+ characters)"
          aria-label="Audit export password"
          value={exportPassword}
          onInput={(e) => setExportPassword(e.currentTarget.value)}
        />
        <button
          type="button"
          class="btn btn-accent"
          disabled={loading || exportPassword.length < 12}
          onClick={() => void (async () => {
            try {
              const result = await api.audit.export({ format: 'encrypted', password: exportPassword });
              setMessage(`Encrypted audit export written to ${result.path}`);
              setExportPassword('');
            } catch {
              setMessage('Encrypted export failed.');
            }
          })()}
        >
          Export encrypted
        </button>
        <button
          type="button"
          class="btn"
          disabled={loading}
          onClick={() => void (async () => {
            if (!window.confirm('Plain JSON exposes every audit detail in readable form. Export anyway?')) return;
            try {
              const result = await api.audit.export({ format: 'json' });
              setMessage(`Plain audit export written to ${result.path}`);
            } catch {
              setMessage('Plain export failed.');
            }
          })()}
        >
          Export plain JSON…
        </button>
        <button
          type="button"
          class="btn"
          disabled={loading}
          onClick={() => void (async () => {
            try {
              const verdict = await api.audit.verify();
              setVerifySummary(
                `Verified ${verdict.count} records` +
                  (verdict.gaps.length > 0 ? ` — ${verdict.gaps.length} missing sequence(s)` : ' — no gaps') +
                  (verdict.duplicates.length > 0 ? `, ${verdict.duplicates.length} duplicate(s)` : '') +
                  '.',
              );
            } catch {
              setVerifySummary('Verification failed.');
            }
          })()}
        >
          Verify chain
        </button>
      </div>
      {verifySummary !== null ? <p class="muted">{verifySummary}</p> : null}
      {message !== null ? <p class="muted">{message}</p> : null}
      <div class="audit-filters">
        <label class="field">
          <span>Range</span>
          <select value={range} onChange={(e) => { setRange(e.currentTarget.value as Range); setPage(1); }}>
            <option value="all">All time</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
          </select>
        </label>
        <label class="field">
          <span>Event type</span>
          <select value={typeFilter} onChange={(e) => { setTypeFilter(e.currentTarget.value); setPage(1); }}>
            <option value="">All types</option>
            {AUDIT_EVENT_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>Subject ID</span>
          <input
            value={subjectId}
            placeholder="optional"
            onInput={(e) => { setSubjectId(e.currentTarget.value); setPage(1); }}
          />
        </label>
        <button type="button" class="btn" onClick={() => void load()} disabled={loading}>
          <RefreshCw size={14} aria-hidden="true" /> {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>
      {error !== null ? (
        <p role="alert" class="form-error">
          {error}
        </p>
      ) : null}
      <div class="panel audit-table-wrap">
        <table class="audit-table">
          <thead>
            <tr>
              <th>Time</th>
              <th>Event</th>
              <th>Subject</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            {entries.map((record) => (
              <tr key={record.seq}>
                <td>{new Date(record.at).toLocaleString()}</td>
                <td>{record.type}</td>
                <td>{record.subjectId ?? '—'}</td>
                <td>{Object.keys(record.detail).length > 0 ? JSON.stringify(record.detail) : '—'}</td>
              </tr>
            ))}
            {entries.length === 0 && !loading ? (
              <tr>
                <td colSpan={4} class="muted">
                  No audit entries match.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
      <div class="audit-pagination">
        <button type="button" class="btn btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}>
          Previous
        </button>
        <span class="muted">
          Page {page} of {pageCount} · {total} entries
        </span>
        <button type="button" class="btn btn-sm" disabled={page >= pageCount} onClick={() => setPage(page + 1)}>
          Next
        </button>
      </div>
    </main>
  );
}
