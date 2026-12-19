/**
 * Build an Electron accelerator string from a captured keydown
 * (plan Phase 12). Returns null when no modifier is held or the key is
 * itself a modifier. Escape is handled by the caller (cancel).
 */
export interface KeyEventLike {
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  key: string;
}

const MODIFIER_KEYS = new Set(['control', 'meta', 'alt', 'shift']);

export function formatAccelerator(event: KeyEventLike): string | null {
  const keyLower = event.key.toLowerCase();
  if (MODIFIER_KEYS.has(keyLower)) return null;
  const modifiers: string[] = [];
  if (event.ctrlKey) modifiers.push('Control');
  if (event.metaKey) modifiers.push('Command');
  if (event.altKey) modifiers.push('Alt');
  if (event.shiftKey) modifiers.push('Shift');
  if (modifiers.length === 0) return null;

  let key = event.key;
  if (key === ' ') key = 'Space';
  else if (key === 'Escape') key = 'Esc';
  else if (key.length === 1) key = key.toUpperCase();
  return [...modifiers, key].join('+');
}
