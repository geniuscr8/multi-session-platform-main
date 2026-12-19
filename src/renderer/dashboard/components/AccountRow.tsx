import { useState } from 'preact/hooks';
import type { Account } from '../../../shared/types.js';

interface AccountRowProps {
  account: Account;
  onOpen: (account: Account) => void;
  onSettings: (account: Account) => void;
  faviconsEnabled: boolean;
}

export function AccountRow({ account, onOpen, onSettings, faviconsEnabled }: AccountRowProps) {
  const [faviconFailed, setFaviconFailed] = useState(false);
  const initial = account.label.trim().charAt(0).toUpperCase() || '?';
  const host = ((): string => {
    try {
      return new URL(account.url).host;
    } catch {
      return account.url;
    }
  })();

  return (
    <article class="row" aria-label={account.label}>
      {faviconsEnabled && !faviconFailed ? (
        <img
          class="favicon"
          src={`app://favicons/${account.partitionKey}`}
          alt=""
          onError={() => setFaviconFailed(true)}
        />
      ) : (
        <span class="avatar avatar-sm" aria-hidden="true">
          {initial}
        </span>
      )}
      <button type="button" class="row-main" onClick={() => onOpen(account)}>
        <span class="row-label" title={account.label}>
          {account.label}
        </span>
        <span class="muted row-host">{host}</span>
      </button>
      <div class="row-tags">
        {account.tags.slice(0, 3).map((tag) => (
          <span class="tag-chip" key={tag}>
            {tag}
          </span>
        ))}
        {account.tags.length > 3 ? <span class="tag-chip">+{account.tags.length - 3}</span> : null}
      </div>
      <button
        type="button"
        class="btn btn-sm"
        aria-label={`Settings for ${account.label}`}
        onClick={() => onSettings(account)}
      >
        Settings
      </button>
    </article>
  );
}
