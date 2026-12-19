import { useState } from 'preact/hooks';
import {
  Activity,
  AlertTriangle,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Eraser,
  ExternalLink,
  FileText,
  Globe,
  HelpCircle,
  MoreHorizontal,
  Pin,
  RefreshCw,
  Settings2,
  Trash2,
  XCircle,
} from 'lucide-preact';
import type { Account } from '../../../shared/types.js';

export interface AccountCardHandlers {
  onOpen: (account: Account) => void;
  onClear: (account: Account) => void;
  onCopyEmail: (account: Account) => void;
  onSettings: (account: Account) => void;
  onOpenExternal: (account: Account) => void;
  onTogglePin: (account: Account) => void;
  onCheckNow: (account: Account) => void;
  onScreenshot: (account: Account) => void;
  onExtract: (account: Account) => void;
  onNetwork: (account: Account) => void;
  selected?: boolean;
  onToggleSelect?: (account: Account) => void;
  onSelectRange?: (account: Account) => void;
  onMove: (account: Account, direction: 'up' | 'down') => void;
  onRemove: (account: Account) => void;
}

interface AccountCardProps {
  account: Account;
  faviconsEnabled: boolean;
  handlers: AccountCardHandlers;
  selected?: boolean;
}

export function accountHost(account: Account): string {
  try {
    return new URL(account.url).host;
  } catch {
    return account.url;
  }
}

export function AccountCard({ account, faviconsEnabled, handlers, selected }: AccountCardProps) {
  const [faviconFailed, setFaviconFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const initial = account.label.trim().charAt(0).toUpperCase() || '?';

  const close = (fn: (a: Account) => void): (() => void) => () => {
    setMenuOpen(false);
    fn(account);
  };

  return (
    <article
      class={selected === true ? 'card selected' : 'card'}
      aria-label={account.label}
      onClick={(event) => {
        if (event.shiftKey) handlers.onSelectRange?.(account);
        else if (event.ctrlKey || event.metaKey) handlers.onToggleSelect?.(account);
      }}
    >
      <div class="avatar-wrap">
        {faviconsEnabled && !faviconFailed ? (
          <img
            class="favicon"
            src={`app://favicons/${account.partitionKey}`}
            alt=""
            onError={() => setFaviconFailed(true)}
          />
        ) : (
          <div class="avatar" aria-hidden="true">
            {initial}
          </div>
        )}
        {account.pinned ? (
          <span class="pin-badge" title="Pinned" aria-label="Pinned">
            <Pin size={10} aria-hidden="true" />
          </span>
        ) : null}
      </div>
      <div class="card-body">
        <h2 class="card-title" title={account.label}>
          {account.label}
        </h2>
        <p class="muted card-host" title={account.url}>
          <HealthIcon status={account.healthStatus} />
          {accountHost(account)}
        </p>
        {account.email !== null ? <p class="card-email">{account.email}</p> : null}
        {account.tags.length > 0 ? (
          <div class="tag-row">
            {account.tags.slice(0, 3).map((tag) => (
              <span class="tag-chip" key={tag}>
                {tag}
              </span>
            ))}
            {account.tags.length > 3 ? <span class="tag-chip">+{account.tags.length - 3}</span> : null}
          </div>
        ) : null}
      </div>
      <div class="card-actions">
        <input
          type="checkbox"
          class="card-select"
          checked={selected ?? false}
          aria-label={`Select ${account.label}`}
          onChange={() => handlers.onToggleSelect?.(account)}
          onClick={(event) => event.stopPropagation()}
        />
        <button
          type="button"
          class="btn btn-sm card-open"
          title="Open session"
          aria-label={`Open ${account.label}`}
          onClick={() => handlers.onOpen(account)}
        >
          <ExternalLink size={13} aria-hidden="true" />
          Open
        </button>
        <span class="menu-wrap">
          <button
            type="button"
            class="btn btn-icon btn-ghost"
            title="More actions"
            aria-label={`More actions for ${account.label}`}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <MoreHorizontal size={15} aria-hidden="true" />
          </button>
          {menuOpen ? (
            <div class="card-menu" role="menu">
              <button type="button" role="menuitem" onClick={close((a) => handlers.onTogglePin(a))}>
                <Pin size={14} aria-hidden="true" /> {account.pinned ? 'Unpin' : 'Pin'}
              </button>
              <button type="button" role="menuitem" onClick={close((a) => handlers.onMove(a, 'up'))}>
                <ChevronUp size={14} aria-hidden="true" /> Move up
              </button>
              <button type="button" role="menuitem" onClick={close((a) => handlers.onMove(a, 'down'))}>
                <ChevronDown size={14} aria-hidden="true" /> Move down
              </button>
              <button type="button" role="menuitem" onClick={close((a) => handlers.onSettings(a))}>
                <Settings2 size={14} aria-hidden="true" /> Settings
              </button>
              <button type="button" role="menuitem" onClick={close((a) => handlers.onOpenExternal(a))}>
                <Globe size={14} aria-hidden="true" /> Open in system browser
              </button>
              <button type="button" role="menuitem" onClick={close((a) => handlers.onCopyEmail(a))}>
                <Copy size={14} aria-hidden="true" /> Copy email
              </button>
              <button type="button" role="menuitem" onClick={close((a) => handlers.onCheckNow(a))}>
                <RefreshCw size={14} aria-hidden="true" /> Check session now
              </button>
              <button type="button" role="menuitem" onClick={close((a) => handlers.onScreenshot(a))}>
                <Camera size={14} aria-hidden="true" /> Full-page screenshot
              </button>
              <button type="button" role="menuitem" onClick={close((a) => handlers.onExtract(a))}>
                <FileText size={14} aria-hidden="true" /> Extract page content
              </button>
              <button type="button" role="menuitem" onClick={close((a) => handlers.onNetwork(a))}>
                <Activity size={14} aria-hidden="true" /> Network log
              </button>
              <button type="button" role="menuitem" onClick={close((a) => handlers.onClear(a))}>
                <Eraser size={14} aria-hidden="true" /> Clear session
              </button>
              <button
                type="button"
                role="menuitem"
                class="menu-danger"
                onClick={close((a) => handlers.onRemove(a))}
              >
                <Trash2 size={14} aria-hidden="true" /> Remove account
              </button>
            </div>
          ) : null}
        </span>
      </div>
    </article>
  );
}

function HealthIcon({ status }: { status: Account['healthStatus'] }) {
  const base = { size: 12, 'aria-hidden': true } as const;
  switch (status) {
    case 'healthy':
      return (
        <span class="health-dot healthy" title="Signed in">
          <CheckCircle2 {...base} /> <span class="sr-only">Signed in</span>
        </span>
      );
    case 'expired':
      return (
        <span class="health-dot expired" title="Session expired — sign in again">
          <AlertTriangle {...base} /> <span class="sr-only">Session expired</span>
        </span>
      );
    case 'error':
      return (
        <span class="health-dot error" title="Health check error">
          <XCircle {...base} /> <span class="sr-only">Check error</span>
        </span>
      );
    default:
      return (
        <span class="health-dot unknown" title="Not checked yet">
          <HelpCircle {...base} /> <span class="sr-only">Not checked</span>
        </span>
      );
  }
}
