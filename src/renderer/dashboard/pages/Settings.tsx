import { ArrowLeft, Keyboard } from 'lucide-preact';
import { useEffect, useState } from 'preact/hooks';
import type { AppVersionInfo, BackupInfo, Config, UpdateStatusInfo } from '../../../shared/types.js';
import { api } from '../api.js';
import { formatAccelerator } from '../hotkeyFormat.js';

type HotkeyField = keyof Config['hotkeys'];

interface SettingsProps {
  config: Config;
  versionInfo: AppVersionInfo | null;
  onSave: (patch: Partial<Config>) => Promise<void>;
  onBack: () => void;
  onWipeAll: (confirm: string) => Promise<void>;
  onOpenCrashesFolder: () => void;
}

const ACCENT_PRESETS = ['#6c8cff', '#a855f7', '#34d399', '#f59e0b', '#f16a6a', '#38bdf8'];

export function Settings({ config, versionInfo, onSave, onBack, onWipeAll, onOpenCrashesFolder }: SettingsProps) {
  const [wipeArmed, setWipeArmed] = useState(false);
  const [wipePhrase, setWipePhrase] = useState('');
  const [capturing, setCapturing] = useState<HotkeyField | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const save = (patch: Partial<Config>): void => {
    void onSave(patch).catch(() => setCaptureError('That shortcut could not be saved. It may already be in use.'));
  };

  useEffect(() => {
    if (capturing === null) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      event.preventDefault();
      if (event.key === 'Escape') {
        setCapturing(null);
        return;
      }
      const accelerator = formatAccelerator(event);
      if (accelerator === null) {
        setCaptureError('Include a modifier (Ctrl, Cmd, Alt, or Shift).');
        return;
      }
      setCaptureError(null);
      setCapturing(null);
      save({ hotkeys: { ...config.hotkeys, [capturing]: accelerator } });
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [capturing, config.hotkeys]);

  return (
    <main class="settings-page">
      <button type="button" class="btn btn-ghost" onClick={onBack}>
        <ArrowLeft size={15} aria-hidden="true" /> Back to accounts
      </button>
      <h1 class="settings-title">Settings</h1>

      <section class="panel settings-section">
        <h2 class="panel-title">Appearance</h2>
        <label class="field">
          <span>Theme</span>
          <select value={config.theme} onChange={(e) => save({ theme: e.currentTarget.value as Config['theme'] })}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
            <option value="high-contrast">High contrast</option>
            <option value="system">System</option>
          </select>
        </label>
        <div class="field">
          <span>Accent color</span>
          <div class="swatches">
            {ACCENT_PRESETS.map((color) => (
              <button
                key={color}
                type="button"
                class={config.accentColor === color ? 'swatch active' : 'swatch'}
                style={{ background: color }}
                aria-label={`Accent ${color}`}
                onClick={() => save({ accentColor: color })}
              />
            ))}
            <input
              type="color"
              aria-label="Custom accent color"
              value={config.accentColor}
              onChange={(e) => save({ accentColor: e.currentTarget.value })}
            />
          </div>
        </div>
        <label class="field">
          <span>Font size</span>
          <select value={config.fontSize} onChange={(e) => save({ fontSize: e.currentTarget.value as Config['fontSize'] })}>
            <option value="sm">Small</option>
            <option value="md">Medium</option>
            <option value="lg">Large</option>
          </select>
        </label>
        <label class="field">
          <span>Default view</span>
          <select value={config.viewMode} onChange={(e) => save({ viewMode: e.currentTarget.value as Config['viewMode'] })}>
            <option value="grid">Grid</option>
            <option value="list">List</option>
          </select>
        </label>
      </section>

      <section class="panel settings-section">
        <h2 class="panel-title"><Keyboard size={14} aria-hidden="true" /> Global shortcuts</h2>
        <p class="muted field-note">Click a field, then press the combination. Esc cancels. Shortcuts work from any app while Multi-Session is running.</p>
        {(['openDashboard', 'openPalette'] as HotkeyField[]).map((field) => (
          <label class="field" key={field}>
            <span>{field === 'openDashboard' ? 'Open dashboard' : 'Open command palette'}</span>
            <button
              type="button"
              class={capturing === field ? 'btn btn-accent' : 'btn'}
              onClick={() => { setCaptureError(null); setCapturing(field); }}
            >
              {capturing === field ? 'Press keys… (Esc cancels)' : config.hotkeys[field]}
            </button>
          </label>
        ))}
        {captureError !== null ? (
          <p role="alert" class="form-error">
            {captureError}
          </p>
        ) : null}
      </section>

      <section class="panel settings-section">
        <h2 class="panel-title">Behavior</h2>
        <label class="check">
          <input
            type="checkbox"
            checked={config.reducedMotion}
            onChange={(e) => save({ reducedMotion: e.currentTarget.checked })}
          />
          <span>Reduce motion (disables transitions and animations)</span>
        </label>
        <label class="check">
          <input
            type="checkbox"
            checked={config.closeToTray}
            onChange={(e) => save({ closeToTray: e.currentTarget.checked })}
          />
          <span>Close dashboard to the tray instead of quitting</span>
        </label>
        <label class="check">
          <input
            type="checkbox"
            checked={config.lockOnTray}
            onChange={(e) => save({ lockOnTray: e.currentTarget.checked })}
          />
          <span>Lock when the dashboard is hidden to the tray</span>
        </label>
        <label class="check">
          <input
            type="checkbox"
            checked={config.sidebarCollapsed}
            onChange={(e) => save({ sidebarCollapsed: e.currentTarget.checked })}
          />
          <span>Collapse sidebar</span>
        </label>
        <label class="field">
          <span>Session health checks</span>
          <select
            value={String(config.healthCheckMinutes)}
            onChange={(e) => save({ healthCheckMinutes: Number(e.currentTarget.value) })}
          >
            <option value="0">Off</option>
            <option value="30">Every 30 minutes</option>
            <option value="60">Hourly</option>
            <option value="240">Every 4 hours (recommended)</option>
            <option value="1440">Daily</option>
          </select>
        </label>
        <p class="muted field-note">
          Checks make one request per account on its own signed-in window — no scripts, no form
          submissions. Very short intervals can trigger site-side security checks.
        </p>
        <label class="check">
          <input
            type="checkbox"
            checked={config.adblockGlobalEnabled}
            onChange={(e) => save({ adblockGlobalEnabled: e.currentTarget.checked })}
          />
          <span>Ad and tracker blocking (applies only to accounts that opt in; downloads filter lists when first used)</span>
        </label>
        <label class="field">
          <span>Update channel</span>
          <select value={config.updateChannel} onChange={(e) => save({ updateChannel: e.currentTarget.value as Config['updateChannel'] })}>
            <option value="latest">Latest (stable)</option>
            <option value="beta">Beta (pre-releases)</option>
          </select>
        </label>
        <UpdateControls />
        <label class="check">
          <input
            type="checkbox"
            checked={config.faviconsEnabled}
            onChange={(e) => save({ faviconsEnabled: e.currentTarget.checked })}
          />
          <span>
            Website icons (favicons) — fetched from each site you open, stored under random names
          </span>
        </label>
      </section>


      <section class="panel settings-section">
        <h2 class="panel-title">Backups</h2>
        <p class="muted field-note">
          Backups protect accounts, groups, settings, and the audit log. They do not protect site
          sessions (partitions are never backed up), and automatic backups need the original
          master password file to read on another machine. Restored accounts always need a fresh
          sign-in.
        </p>
        <BackupsSection />
      </section>

      <section class="panel settings-section">
        <h2 class="panel-title">About</h2>
        <ul class="storage-sizes">
          <li><span>App version</span><strong>{versionInfo?.version ?? '—'}</strong></li>
          <li><span>Electron</span><strong>{versionInfo?.electron ?? '—'}</strong></li>
          <li><span>Node (bundled)</span><strong>{versionInfo?.node ?? '—'}</strong></li>
          <li><span>Build date</span><strong>{typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : '—'}</strong></li>
          <li><span>Commit</span><strong>{typeof __COMMIT_SHA__ === 'string' ? __COMMIT_SHA__ : '—'}</strong></li>
        </ul>
        <button
          type="button"
          class="btn"
          disabled={versionInfo === null}
          onClick={() => {
            const info = {
              version: versionInfo?.version ?? 'unknown',
              electron: versionInfo?.electron ?? 'unknown',
              node: versionInfo?.node ?? 'unknown',
              buildDate: typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : 'unknown',
              commit: typeof __COMMIT_SHA__ === 'string' ? __COMMIT_SHA__ : 'unknown',
            };
            void navigator.clipboard?.writeText(JSON.stringify(info, null, 2)).catch(() => undefined);
          }}
        >
          Copy info
        </button>
      </section>

      <section class="panel settings-section danger-zone">
        <h2 class="panel-title">Advanced</h2>
        <label class="check">
          <input
            type="checkbox"
            checked={config.crashDumpsEnabled}
            onChange={(e) => save({ crashDumpsEnabled: e.currentTarget.checked })}
          />
          <span>Local crash dumps (may contain memory contents; never uploaded)</span>
        </label>
        <button type="button" class="btn" onClick={onOpenCrashesFolder}>
          Open crashes folder
        </button>
        <h2 class="panel-title danger-title">Danger zone</h2>
        <p class="muted field-note">
          Wipe all data permanently deletes accounts, settings, audit log, backups, and every saved
          site session. Logs are kept. The app will quit afterwards.
        </p>
        {!wipeArmed ? (
          <button type="button" class="btn btn-danger" onClick={() => setWipeArmed(true)}>
            Wipe all data…
          </button>
        ) : (
          <div class="wipe-confirm">
            <label class="field">
              <span>Type WIPE-ALL-DATA to confirm</span>
              <input
                value={wipePhrase}
                onInput={(e) => setWipePhrase(e.currentTarget.value)}
                aria-label="Type WIPE-ALL-DATA to confirm"
              />
            </label>
            <div class="modal-actions">
              <button
                type="button"
                class="btn"
                onClick={() => {
                  setWipeArmed(false);
                  setWipePhrase('');
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                class="btn btn-danger-solid"
                disabled={wipePhrase !== 'WIPE-ALL-DATA'}
                onClick={() => void onWipeAll(wipePhrase)}
              >
                Wipe everything
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}


function BackupsSection() {
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [exportPassword, setExportPassword] = useState('');
  const [restoreFor, setRestoreFor] = useState<string | null>(null);
  const [restoreMode, setRestoreMode] = useState<'merge' | 'replace'>('replace');
  const [restorePassword, setRestorePassword] = useState('');
  const [confirmPhrase, setConfirmPhrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function reload(): Promise<void> {
    try {
      setBackups(await api.backup.list());
    } catch {
      setMessage('Could not list backups.');
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  async function act(fn: () => Promise<void>): Promise<void> {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch {
      setMessage('That backup action failed.');
    } finally {
      setBusy(false);
      await reload();
    }
  }

  return (
    <div class="backups-section">
      <div class="backup-actions">
        <button
          type="button"
          class="btn btn-accent"
          disabled={busy}
          onClick={() => void act(async () => { await api.backup.create({ kind: 'auto' }); setMessage('Backup created and verified.'); })}
        >
          Create backup now
        </button>
        <input
          type="password"
          placeholder="Export password (12+ characters)"
          aria-label="Export password"
          value={exportPassword}
          onInput={(e) => setExportPassword(e.currentTarget.value)}
        />
        <button
          type="button"
          class="btn"
          disabled={busy || exportPassword.length < 12}
          onClick={() => void act(async () => { await api.backup.create({ kind: 'manual', password: exportPassword }); setExportPassword(''); setMessage('Manual export created.'); })}
        >
          Create manual export
        </button>
      </div>
      {message !== null ? <p class="muted">{message}</p> : null}
      {backups.length === 0 ? (
        <p class="muted">No backups yet.</p>
      ) : (
        <ul class="backup-list">
          {backups.map((backup) => (
            <li key={backup.filename} class="backup-row">
              <span class="backup-kind">{backup.kind}</span>
              <span class="backup-when">{new Date(backup.createdAt).toLocaleString()}</span>
              <span class="muted">{Math.round(backup.size / 1024)} KB</span>
              <span class={backup.verifiedAt !== null ? 'backup-verified' : 'muted'}>
                {backup.verifiedAt !== null ? 'Verified' : 'Unverified'}
              </span>
              <button
                type="button"
                class="btn btn-sm"
                disabled={busy}
                onClick={() => void act(async () => {
                  const verdict = await api.backup.verify({ filename: backup.filename });
                  setMessage(verdict.valid ? 'Backup is valid.' : `Backup is damaged (${verdict.reason ?? 'unknown'}).`);
                })}
              >
                Verify
              </button>
              <button
                type="button"
                class="btn btn-sm"
                disabled={busy}
                onClick={() => { setRestoreFor(backup.filename); setConfirmPhrase(''); setRestorePassword(''); }}
              >
                Restore
              </button>
              <button
                type="button"
                class="btn btn-sm btn-danger-text"
                disabled={busy}
                onClick={() => void act(async () => { await api.backup.delete(backup.filename); })}
              >
                Delete
              </button>
              {restoreFor === backup.filename ? (
                <div class="backup-restore-form">
                  <label class="field">
                    <span>Mode</span>
                    <select value={restoreMode} onChange={(e) => setRestoreMode(e.currentTarget.value as 'merge' | 'replace')}>
                      <option value="replace">Replace everything</option>
                      <option value="merge">Merge (no overwrites)</option>
                    </select>
                  </label>
                  {backup.kind === 'manual' || backup.kind === 'export' ? (
                    <label class="field">
                      <span>Export password</span>
                      <input type="password" value={restorePassword} onInput={(e) => setRestorePassword(e.currentTarget.value)} />
                    </label>
                  ) : null}
                  <label class="field">
                    <span>Type RESTORE to confirm</span>
                    <input value={confirmPhrase} onInput={(e) => setConfirmPhrase(e.currentTarget.value)} />
                  </label>
                  <div class="modal-actions">
                    <button type="button" class="btn btn-sm" onClick={() => setRestoreFor(null)}>
                      Cancel
                    </button>
                    <button
                      type="button"
                      class="btn btn-sm btn-accent"
                      disabled={busy || confirmPhrase !== 'RESTORE'}
                      onClick={() => void act(async () => {
                        const result = await api.backup.restore({
                          filename: backup.filename,
                          mode: restoreMode,
                          ...(restorePassword !== '' ? { password: restorePassword } : {}),
                        });
                        setRestoreFor(null);
                        setMessage(`Restored ${result.restoredAccounts} accounts. Sign in again in each restored account window.`);
                      })}
                    >
                      Restore backup
                    </button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}


function UpdateControls() {
  const [status, setStatus] = useState<UpdateStatusInfo | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(fn: () => Promise<UpdateStatusInfo>): Promise<void> {
    setBusy(true);
    try {
      setStatus(await fn());
    } catch {
      setStatus({ state: 'error', version: null, percent: null, error: 'UPDATE_CHECK_FAILED' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class="update-controls">
      <button type="button" class="btn btn-sm" disabled={busy} onClick={() => void act(() => api.update.check())}>
        {busy ? 'Checking…' : 'Check for updates'}
      </button>
      {status !== null ? (
        <span class="muted">
          {status.state === 'ready'
            ? `Version ${status.version ?? ''} downloaded — restart to install from the banner.`
            : status.state === 'available'
              ? `Version ${status.version ?? ''} available (downloading…).`
              : status.state === 'downloading'
                ? `Downloading… ${status.percent ?? 0}%`
                : status.state === 'checking'
                  ? 'Checking…'
                  : status.state === 'error'
                    ? 'Update check failed. Try again later.'
                    : 'Up to date.'}
        </span>
      ) : null}
    </div>
  );
}
