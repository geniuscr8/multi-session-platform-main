import type { Config } from '../../shared/types.js';

/**
 * Theme application (plan Phase 10): CSS-variable driven, with a
 * localStorage cache so the first paint already uses the saved theme.
 */
export type ResolvedTheme = 'dark' | 'light' | 'high-contrast';

export function resolveTheme(theme: Config['theme'], systemPrefersDark: boolean): ResolvedTheme {
  if (theme === 'system') return systemPrefersDark ? 'dark' : 'light';
  return theme;
}

const CACHE_KEY = 'msp-theme-cache';

interface ThemeCache {
  theme: string;
  accentColor: string;
  fontSize: string;
}

export function cacheTheme(config: Pick<Config, 'theme' | 'accentColor' | 'fontSize'>): void {
  try {
    localStorage.setItem(
      CACHE_KEY,
      JSON.stringify({ theme: config.theme, accentColor: config.accentColor, fontSize: config.fontSize }),
    );
  } catch {
    // storage unavailable: theme still applies for this session
  }
}

export function readThemeCache(): ThemeCache | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw === null ? null : (JSON.parse(raw) as ThemeCache);
  } catch {
    return null;
  }
}

/** Apply cached theme before first paint (avoids a theme flash). */
export function applyCachedTheme(): void {
  const cached = readThemeCache();
  if (cached === null) return;
  const root = document.documentElement;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const theme = cached.theme === 'system' ? (prefersDark ? 'dark' : 'light') : cached.theme;
  root.dataset['theme'] = theme;
  root.dataset['fontsize'] = cached.fontSize;
  if (/^#[0-9a-fA-F]{6}$/.test(cached.accentColor)) {
    root.style.setProperty('--accent', cached.accentColor);
  }
}

export function applyTheme(config: Config): void {
  const root = document.documentElement;
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset['theme'] = resolveTheme(config.theme, prefersDark);
  root.dataset['fontsize'] = config.fontSize;
  root.dataset['reduced'] = config.reducedMotion ? 'true' : 'false';
  root.style.setProperty('--accent', config.accentColor);
  cacheTheme(config);
}
