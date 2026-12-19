import { signal } from '@preact/signals';

/** Signal-based router (plan Phase 10): dashboard ⇄ settings. */
export type Route = 'dashboard' | 'settings' | 'audit' | 'storage' | 'diagnostics' | 'recovery';

export const route = signal<Route>('dashboard');

export function navigate(next: Route): void {
  route.value = next;
}
