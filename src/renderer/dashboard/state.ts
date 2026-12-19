import { computed, signal } from '@preact/signals';
import type { Account, Config, Group, Template, Workspace } from '../../shared/types.js';
import { filterAccounts, type GroupFilter } from './dashboardData.js';

/** Dashboard UI state (plan Phase 5). */
export const accounts = signal<Account[]>([]);
export const groups = signal<Group[]>([]);
export const config = signal<Config | null>(null);
export const openSessionCount = signal(0);
export const groupFilter = signal<GroupFilter>(null);
export const searchQuery = signal('');
export const workspaces = signal<Workspace[]>([]);
export const templates = signal<Template[]>([]);
export const selectedIds = signal<Set<string>>(new Set());
export const addModalOpen = signal(false);
export const busy = signal(false);
export const toast = signal<{ kind: 'info' | 'error'; message: string } | null>(null);
export const accountCount = computed(() => accounts.value.length);

/** Accounts visible under the current sidebar filter + search (pinned first). */
export const visibleAccounts = computed(() =>
  filterAccounts(accounts.value, { groupFilter: groupFilter.value, query: searchQuery.value }),
);

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export function showToast(kind: 'info' | 'error', message: string, ms = 3000): void {
  toast.value = { kind, message };
  if (toastTimer !== null) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (toast.value?.message === message) toast.value = null;
    toastTimer = null;
  }, ms);
}
