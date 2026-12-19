import { Search, X } from 'lucide-preact';
import { useEffect, useRef, useState } from 'preact/hooks';

interface SearchBarProps {
  onQuery: (query: string) => void;
}

export function SearchBar({ onQuery }: SearchBarProps) {
  const [value, setValue] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const timer = setTimeout(() => onQuery(value), 120);
    return () => clearTimeout(timer);
  }, [value, onQuery]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div class="searchbar">
      <Search size={16} class="search-icon" aria-hidden="true" />
      <input
        ref={inputRef}
        type="search"
        placeholder="Search accounts, tags, notes… (Ctrl+F)"
        aria-label="Search accounts"
        value={value}
        onInput={(event) => setValue(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            setValue('');
            onQuery('');
            inputRef.current?.blur();
          }
        }}
      />
      {value !== '' ? (
        <button
          type="button"
          class="btn btn-icon btn-ghost"
          aria-label="Clear search"
          onClick={() => {
            setValue('');
            onQuery('');
          }}
        >
          <X size={14} aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
