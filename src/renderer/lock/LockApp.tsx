import { Lock } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { ApiError, unwrap } from '../dashboard/api.js';

export function LockApp() {
  const [password, setPasswordValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  async function submit(event: Event): Promise<void> {
    event.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await unwrap(window.api.lock.unlock(password));
      // Main closes this window and opens the dashboard.
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not unlock the app.');
      setPasswordValue('');
      inputRef.current?.focus();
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
        <h1>Unlock Multi-Session Platform</h1>
        <p class="muted">Enter your master password to open your sessions.</p>
        <form class="screen-form" onSubmit={(event) => void submit(event)}>
          <label class="field">
            <span>Master password</span>
            <input
              ref={inputRef}
              type="password"
              autocomplete="current-password"
              value={password}
              onInput={(event) => setPasswordValue(event.currentTarget.value)}
            />
          </label>
          {error !== null ? (
            <p role="alert" class="form-error">
              {error}
            </p>
          ) : null}
          <button type="submit" class="btn btn-accent" disabled={submitting || password === ''}>
            {submitting ? 'Unlocking…' : 'Unlock'}
          </button>
        </form>
        <p class="screen-note">
          Too many attempts trigger a growing delay for your protection. There is no password
          recovery — if you forget the password, stored data cannot be recovered.
        </p>
      </main>
    </div>
  );
}
