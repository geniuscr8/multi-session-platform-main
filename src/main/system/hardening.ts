export interface KeyInputLike {
  key: string;
  control: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
}

/**
 * DevTools shortcuts blocked in production builds (plan Phase 20):
 * F12, Ctrl+Shift+I, Ctrl+Shift+J. Unpackaged builds are unaffected so
 * developers can still use the `--dev-tools` flag workflow.
 */
export function isDevToolsShortcut(input: KeyInputLike): boolean {
  if (input.key === 'F12') return true;
  const key = input.key.toLowerCase();
  if ((input.control || input.meta) && input.shift && (key === 'i' || key === 'j')) {
    return true;
  }
  return false;
}
