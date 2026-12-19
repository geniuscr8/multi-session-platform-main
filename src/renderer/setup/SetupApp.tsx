import { Check, Lock, X } from 'lucide-preact';
import { useMemo, useState } from 'preact/hooks';
import { ApiError, unwrap } from '../dashboard/api.js';
import { checkPasswordPolicy } from '../../main/security/masterPassword.js';

function strengthScore(password: string): number {
  let score = 0;
  if (password.length >= 12) score += 1;
  if (password.length >= 16) score += 1;
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1;
  if (/[0-9]/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  return Math.min(score, 4);
}

const STRENGTH_COLORS = ['#f16a6a', '#f59e0b', '#fbbf24', '#34d399', '#34d399'];

export function SetupApp() {
  const [password, setPasswordValue] = useState('');
  const [confirm, setConfirm] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const policy = useMemo(() => checkPasswordPolicy(password), [password]);
  const rules = [
    { label: 'At least 12 characters', met: password.length >= 12 },
    { label: 'At least one letter', met: /[A-Za-z]/.test(password) },
    { label: 'At least one digit', met: /[0-9]/.test(password) },
    { label: 'Passwords match', met: confirm.length > 0 && confirm === password },
  ];
  const score = strengthScore(password);

  async function submit(event: Event): Promise<void> {
    event.preventDefault();
    setError(null);
    if (confirm !== password) {
      setError('Passwords do not match.');
      return;
    }
    setSubmitting(true);
    try {
      await unwrap(window.api.lock.setup(password));
      // Main closes this window and opens the lock screen.
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not set the master password.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div class="screen-wrap">
      <main class="screen">
        <div class="screen-mark" aria-hidden="true">
          <Lock size={20} />
        </div>
        <h1>Set your master password</h1>
        <p class="muted">
          This password encrypts your accounts, groups, and settings. There is no password recovery:
          if you forget it, the stored data cannot be recovered.
        </p>
        <form class="screen-form" onSubmit={(event) => void submit(event)}>
          <label class="field">
            <span>Master password</span>
            <input
              type="password"
              autocomplete="new-password"
              value={password}
              onInput={(event) => setPasswordValue(event.currentTarget.value)}
            />
          </label>
          <div class="strength" aria-hidden="true">
            <div
              class="strength-fill"
              style={{
                width: `${(score / 4) * 100}%`,
                background: STRENGTH_COLORS[score] ?? '#f16a6a',
              }}
            />
          </div>
          <label class="field">
            <span>Confirm password</span>
            <input
              type="password"
              autocomplete="new-password"
              value={confirm}
              onInput={(event) => setConfirm(event.currentTarget.value)}
            />
          </label>
          <ul class="policy-list">
            {rules.map((rule) => (
              <li key={rule.label} class={rule.met ? 'met' : undefined}>
                {rule.met ? <Check size={13} aria-hidden="true" /> : <X size={13} aria-hidden="true" />}
                {rule.label}
              </li>
            ))}
          </ul>
          <label class="check">
            <input
              type="checkbox"
              checked={accepted}
              onChange={(event) => setAccepted(event.currentTarget.checked)}
            />
            <span>
              I understand there is no password recovery, and that programs running as my OS user can
              still read active site sessions while the app is unlocked.
            </span>
          </label>
          {error !== null ? (
            <p role="alert" class="form-error">
              {error}
            </p>
          ) : null}
          <button
            type="submit"
            class="btn btn-accent"
            disabled={submitting || !policy.ok || confirm !== password || !accepted}
          >
            {submitting ? 'Setting up…' : 'Set password'}
          </button>
        </form>
        <p class="screen-note">
          Stored data is encrypted at rest. Use full-disk encryption (BitLocker, FileVault, or LUKS on
          the drive holding the app data) to protect it while the computer is off.
        </p>
      </main>
    </div>
  );
}
