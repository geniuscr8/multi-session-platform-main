import { describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script module without types
import * as refreshUaModule from '../../../scripts/refresh-ua.mjs';

interface RefreshUaModule {
  parseChromeVersion(this: void, payload: unknown): string | null;
  parseFirefoxVersion(this: void, payload: unknown): string | null;
  suggestedPresets(this: void, chromeVersion: string, firefoxVersion: string): Record<string, string>;
}

// The .mjs script has no types; the interface above is the contract.
// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
const refreshUa: RefreshUaModule = refreshUaModule;
const { parseChromeVersion, parseFirefoxVersion, suggestedPresets } = refreshUa;

describe('refresh-ua parsing (plan Phase 34)', () => {
  it('parses chromiumdash payloads', () => {
    expect(parseChromeVersion([{ version: '140.0.7339.0' }])).toBe('140.0.7339.0');
    expect(parseChromeVersion({ versions: [{ version: '141.0.0.0' }] })).toBe('141.0.0.0');
    expect(parseChromeVersion(null)).toBeNull();
    expect(parseChromeVersion({})).toBeNull();
  });

  it('parses product-details Firefox payloads', () => {
    expect(parseFirefoxVersion({ LATEST_FIREFOX_VERSION: '140.3.0' })).toBe('140.3.0');
    expect(parseFirefoxVersion({})).toBeNull();
  });

  it('builds suggested preset strings from parsed versions', () => {
    const presets = suggestedPresets('141.0.7390.65', '140.3.0');
    expect(presets['chrome-win']).toContain('Chrome/141.0.7390.65');
    expect(presets['edge-win']).toContain('Edg/141.0.0.0');
    expect(presets['firefox-win']).toContain('Firefox/140.3.0');
    expect(presets['firefox-win']).toContain('rv:140.3.0');
    expect(presets['safari-mac']).toContain('Safari/605.1.15');
  });
});
