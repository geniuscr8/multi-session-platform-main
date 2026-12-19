import { useEffect, useRef, useState } from 'preact/hooks';
import { ApiError } from '../api.js';
import {
  USER_AGENT_PRESET_LABELS,
  USER_AGENT_PRESETS,
  userAgentPresets,
  type UserAgentPreset,
} from '../../../main/features/userAgent.js';
import { isValidUserAgent } from '../../../main/accounts/validation.js';
import type { Account, AccountPatch, DeviceProfileId, Group } from '../../../shared/types.js';
import { DEVICE_PROFILES } from '../../../shared/types.js';

type UaChoice = 'default' | UserAgentPreset | 'custom';

interface AccountSettingsModalProps {
  account: Account | null;
  groups: Group[];
  onClose: () => void;
  onSave: (id: string, patch: AccountPatch) => Promise<void>;
}

const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])';

export function AccountSettingsModal({ account, groups, onClose, onSave }: AccountSettingsModalProps) {
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [group, setGroup] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [notes, setNotes] = useState('');
  const [email, setEmail] = useState('');
  const [uaChoice, setUaChoice] = useState<UaChoice>('default');
  const [adblockEnabled, setAdblockEnabled] = useState(false);
  const [deviceProfile, setDeviceProfile] = useState<DeviceProfileId>('native');
  const [customUa, setCustomUa] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (account === null) return;
    setLabel(account.label);
    setUrl(account.url);
    setGroup(account.group ?? '');
    setTagsText(account.tags.join(', '));
    setNotes(account.notes ?? '');
    setEmail(account.email ?? '');
    setAdblockEnabled(account.adblockEnabled);
    setDeviceProfile(account.deviceProfile ?? 'native');
    setError(null);
    // Classify the stored UA: null -> default, preset match -> preset, else custom.
    if (account.userAgent === null) {
      setUaChoice('default');
      setCustomUa('');
    } else {
      const presets = userAgentPresets();
      const match = (Object.entries(presets) as Array<[UserAgentPreset, string]>).find(
        ([, value]) => value === account.userAgent,
      );
      if (match !== undefined) {
        setUaChoice(match[0]);
        setCustomUa('');
      } else {
        setUaChoice('custom');
        setCustomUa(account.userAgent);
      }
    }
    labelRef.current?.focus();
  }, [account]);

  if (account === null) return null;

  async function submit(event: Event): Promise<void> {
    event.preventDefault();
    if (account === null) return;
    setError(null);

    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter((t) => t !== '');
    for (const tag of tags) {
      if (tag.length > 32) {
        setError('Each tag must be 32 characters or fewer.');
        return;
      }
    }
    if (tags.length > 20) {
      setError('At most 20 tags are allowed.');
      return;
    }
    if (notes.length > 2000) {
      setError('Notes must be 2000 characters or fewer.');
      return;
    }
    if (email.trim() !== '' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address, or leave it empty.');
      return;
    }

    let userAgent: string | null;
    if (uaChoice === 'default') {
      userAgent = null;
    } else if (uaChoice === 'custom') {
      if (!isValidUserAgent(customUa.trim())) {
        setError('A custom user agent must start with "Mozilla/" and use printable ASCII (max 512 chars).');
        return;
      }
      userAgent = customUa.trim();
    } else {
      userAgent = userAgentPresets()[uaChoice];
    }

    const patch: AccountPatch = {
      label: label.trim(),
      url: url.trim(),
      group: group === '' ? null : group,
      tags,
      notes: notes === '' ? null : notes,
      email: email.trim() === '' ? null : email.trim(),
      userAgent,
      adblockEnabled,
      deviceProfile: deviceProfile === 'native' ? null : deviceProfile,
    };

    setSubmitting(true);
    try {
      await onSave(account.id, patch);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save settings.');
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
    if (event.key !== 'Tab' || dialogRef.current === null) return;
    const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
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

  return (
    <div class="overlay">
      <div
        ref={dialogRef}
        class="modal modal-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-title"
        onKeyDown={onKeyDown}
      >
        <h2 id="settings-title">Account settings</h2>
        <form onSubmit={(event) => void submit(event)}>
          <label class="field">
            <span>Label</span>
            <input ref={labelRef} value={label} maxLength={80} required onInput={(e) => setLabel(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>URL</span>
            <input value={url} required onInput={(e) => setUrl(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>Group</span>
            <select value={group} onChange={(e) => setGroup(e.currentTarget.value)}>
              <option value="">Ungrouped</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
          </label>
          <label class="field">
            <span>Tags (comma separated)</span>
            <input value={tagsText} onInput={(e) => setTagsText(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>Login email</span>
            <input
              type="email"
              value={email}
              placeholder="you@example.com"
              onInput={(e) => setEmail(e.currentTarget.value)}
            />
          </label>
          <p class="muted field-note">Stored encrypted inside the app. Passwords are never stored.</p>
          <label class="field">
            <span>Notes ({notes.length}/2000)</span>
            <textarea rows={3} value={notes} onInput={(e) => setNotes(e.currentTarget.value)} />
          </label>
          <label class="field">
            <span>User agent</span>
            <select
              value={uaChoice}
              onChange={(e) => setUaChoice(e.currentTarget.value as UaChoice)}
            >
              <option value="default">Default (follow global setting)</option>
              {USER_AGENT_PRESETS.map((preset) => (
                <option key={preset} value={preset}>
                  {USER_AGENT_PRESET_LABELS[preset]}
                </option>
              ))}
              <option value="custom">Custom…</option>
            </select>
          </label>
          <label class="field">
            <span>Device profile (applied when the window opens)</span>
            <select
              value={deviceProfile}
              onChange={(e) => setDeviceProfile(e.currentTarget.value as DeviceProfileId)}
            >
              {DEVICE_PROFILES.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.label}
                </option>
              ))}
            </select>
          </label>
          <label class="check">
            <input
              type="checkbox"
              checked={adblockEnabled}
              onChange={(e) => setAdblockEnabled(e.currentTarget.checked)}
            />
            <span>Block ads and trackers in this account's windows (needs the global toggle in Settings)</span>
          </label>
          {uaChoice === 'custom' ? (
            <label class="field">
              <span>Custom user agent</span>
              <input
                value={customUa}
                maxLength={512}
                onInput={(e) => setCustomUa(e.currentTarget.value)}
              />
            </label>
          ) : null}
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
              {submitting ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
