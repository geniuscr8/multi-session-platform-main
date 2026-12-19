import { describe, expect, it } from 'vitest';
import {
  resolveUserAgent,
  userAgentPresets,
} from '../../../src/main/features/userAgent.js';
import { isValidUserAgent } from '../../../src/main/accounts/validation.js';

describe('user-agent presets (plan Phase 9)', () => {
  const presets = userAgentPresets('140.0.7339.0');

  it('builds realistic preset strings for the Chromium baseline', () => {
    expect(presets['chrome-win']).toContain('Chrome/140.0.7339.0');
    expect(presets['chrome-win']).toContain('Windows NT 10.0');
    expect(presets['edge-win']).toContain('Edg/140.0.0.0');
    expect(presets['firefox-win']).toContain('Firefox/140.0');
    expect(presets['safari-mac']).toContain('Version/18.0 Safari/605.1.15');
    for (const ua of Object.values(presets)) {
      expect(isValidUserAgent(ua)).toBe(true);
    }
  });

  it('resolves account override over global over chrome-win', () => {
    const custom = 'Mozilla/5.0 CustomAgent/1.0';
    expect(
      resolveUserAgent({ userAgent: custom }, { defaultUserAgent: 'Mozilla/5.0 Global/1.0' }, '140.0.0.0'),
    ).toBe(custom);
    expect(
      resolveUserAgent({ userAgent: null }, { defaultUserAgent: 'Mozilla/5.0 Global/1.0' }, '140.0.0.0'),
    ).toBe('Mozilla/5.0 Global/1.0');
    expect(resolveUserAgent({ userAgent: null }, { defaultUserAgent: null }, '140.0.0.0')).toBe(
      userAgentPresets('140.0.0.0')['chrome-win'],
    );
  });
});
