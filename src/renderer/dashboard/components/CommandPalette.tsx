import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Lock, Plus, Search, Settings2 } from 'lucide-preact';
import type { Account } from '../../../shared/types.js';
import { fuzzyFilter } from '../../shared/fuzzy.js';

interface PaletteEntry {
  id: string;
  kind: 'account' | 'action';
  title: string;
  subtitle: string;
  run: () => void;
}

interface CommandPaletteProps {
  accounts: Account[];
  onClose: () => void;
  onOpenAccount: (account: Account) => void;
  onAddAccount: () => void;
  onOpenSettings: () => void;
  onLock: () => void;
}

const MAX_VISIBLE = 8;

export function CommandPalette({
  accounts,
  onClose,
  onOpenAccount,
  onAddAccount,
  onOpenSettings,
  onLock,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastEnterRef = useRef(0);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const entries = useMemo<PaletteEntry[]>(() => {
    const accountEntries: PaletteEntry[] = accounts.map((account) => ({
      id: `account:${account.id}`,
      kind: 'account',
      title: account.label,
      subtitle: hostOf(account.url),
      run: () => onOpenAccount(account),
    }));
    const actions: PaletteEntry[] = [
      {
        id: 'action:add',
        kind: 'action',
        title: 'Add account',
        subtitle: 'Action',
        run: onAddAccount,
      },
      {
        id: 'action:settings',
        kind: 'action',
        title: 'Open settings',
        subtitle: 'Action',
        run: onOpenSettings,
      },
      {
        id: 'action:lock',
        kind: 'action',
        title: 'Lock app',
        subtitle: 'Action',
        run: onLock,
      },
    ];
    return [...accountEntries, ...actions];
  }, [accounts, onOpenAccount, onAddAccount, onOpenSettings, onLock]);

  const results = useMemo<PaletteEntry[]>(() => {
    if (query.trim() === '') {
      const recent = [...accounts]
        .filter((a) => a.lastOpenedAt !== null)
        .sort((a, b) => String(b.lastOpenedAt).localeCompare(String(a.lastOpenedAt)))
        .slice(0, 5)
        .map((a) => `account:${a.id}`);
      const recentEntries = recent
        .map((id) => entries.find((e) => e.id === id))
        .filter((e): e is PaletteEntry => e !== undefined);
      const actions = entries.filter((e) => e.kind === 'action');
      return [...recentEntries, ...actions].slice(0, MAX_VISIBLE);
    }
    return fuzzyFilter(entries, query, (entry) => [entry.title, entry.subtitle]).map(
      (scored) => scored.item,
    );
  }, [entries, accounts, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  function runEntry(entry: PaletteEntry): void {
    onClose();
    entry.run();
  }

  function onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((current) => {
        const next = current + delta;
        if (next < 0) return 0;
        if (next >= results.length) return Math.max(0, results.length - 1);
        return next;
      });
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (event.repeat) return;
      const now = Date.now();
      if (now - lastEnterRef.current < 300) return;
      lastEnterRef.current = now;
      const entry = results[activeIndex];
      if (entry !== undefined) runEntry(entry);
    }
  }

  return (
    <div class="overlay palette-overlay" onClick={onClose}>
      <div
        class="palette"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={onKeyDown}
      >
        <div class="palette-input-row">
          <Search size={16} class="search-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            value={query}
            placeholder="Type an account name or action…"
            aria-label="Command search"
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
        </div>
        {results.length === 0 ? (
          <p class="muted palette-empty">No matches</p>
        ) : (
          <ul class="palette-results" role="listbox">
            {results.slice(0, MAX_VISIBLE).map((entry, index) => (
              <li key={entry.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={index === activeIndex}
                  class={index === activeIndex ? 'palette-item active' : 'palette-item'}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => runEntry(entry)}
                >
                  {entry.kind === 'action' ? (
                    <span class="palette-glyph" aria-hidden="true">
                      {entry.id === 'action:add' ? (
                        <Plus size={15} />
                      ) : entry.id === 'action:settings' ? (
                        <Settings2 size={15} />
                      ) : (
                        <Lock size={15} />
                      )}
                    </span>
                  ) : (
                    <span class="avatar avatar-sm" aria-hidden="true">
                      {entry.title.trim().charAt(0).toUpperCase() || '?'}
                    </span>
                  )}
                  <span class="palette-text">
                    <span class="palette-title">{entry.title}</span>
                    <span class="palette-subtitle">{entry.subtitle}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
