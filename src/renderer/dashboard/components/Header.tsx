import { Plus } from 'lucide-preact';
import { SearchBar } from './SearchBar.js';

interface HeaderProps {
  onAdd: () => void;
  onQuery: (query: string) => void;
}

export function Header({ onAdd, onQuery }: HeaderProps) {
  return (
    <header class="topbar">
      <SearchBar onQuery={onQuery} />
      <button type="button" class="btn btn-accent" onClick={onAdd}>
        <Plus size={16} aria-hidden="true" />
        <span>Add account</span>
      </button>
    </header>
  );
}
