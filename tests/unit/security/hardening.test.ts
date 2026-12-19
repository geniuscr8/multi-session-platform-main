import { describe, expect, it } from 'vitest';
import { isDevToolsShortcut } from '../../../src/main/system/hardening.js';

describe('DevTools shortcut blocking (plan Phase 20)', () => {
  it('blocks F12 and Ctrl+Shift+I/J', () => {
    expect(isDevToolsShortcut({ key: 'F12', control: false, meta: false, alt: false, shift: false })).toBe(true);
    expect(isDevToolsShortcut({ key: 'i', control: true, meta: false, alt: false, shift: true })).toBe(true);
    expect(isDevToolsShortcut({ key: 'J', control: true, meta: false, alt: false, shift: true })).toBe(true);
    expect(isDevToolsShortcut({ key: 'i', control: false, meta: true, alt: false, shift: true })).toBe(true);
  });
  it('allows ordinary shortcuts', () => {
    expect(isDevToolsShortcut({ key: 'k', control: true, meta: false, alt: false, shift: false })).toBe(false);
    expect(isDevToolsShortcut({ key: '0', control: true, meta: false, alt: false, shift: false })).toBe(false);
    expect(isDevToolsShortcut({ key: 'i', control: true, meta: false, alt: false, shift: false })).toBe(false);
  });
});
