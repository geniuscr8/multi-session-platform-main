import type { Account, Config } from '../../shared/types.js';

/**
 * User-agent handling (plan Phase 9). Compatibility option only: it must
 * never be used to evade site controls. Presets track the pinned Electron
 * baseline and are reviewed quarterly (Phase 34).
 */
export type UserAgentPreset = 'chrome-win' | 'edge-win' | 'firefox-win' | 'safari-mac';

export const USER_AGENT_PRESETS: readonly UserAgentPreset[] = [
  'chrome-win',
  'edge-win',
  'firefox-win',
  'safari-mac',
];

export const USER_AGENT_PRESET_LABELS: Record<UserAgentPreset, string> = {
  'chrome-win': 'Chrome (Windows)',
  'edge-win': 'Edge (Windows)',
  'firefox-win': 'Firefox (Windows)',
  'safari-mac': 'Safari (macOS)',
};

function platformToken(platform: string): string {
  switch (platform) {
    case 'darwin':
      return 'Macintosh; Intel Mac OS X 10_15_7';
    case 'win32':
      return 'Windows NT 10.0; Win64; x64';
    default:
      return 'X11; Linux x86_64';
  }
}

/** Host process facts, read defensively so browser bundles can import this module. */
function hostProcess(): { platform: string; chromeVersion: string } {
  const proc = (globalThis as { process?: { platform?: string; versions?: { chrome?: string } } }).process;
  return {
    platform: proc?.platform ?? 'win32',
    chromeVersion: proc?.versions?.chrome ?? '130.0.0.0',
  };
}

function chromeMajor(chromeVersion: string): string {
  const major = chromeVersion.split('.')[0];
  return major !== undefined && major !== '' ? major : '130';
}

/** Preset UA strings for the current Chromium baseline. */
export function userAgentPresets(
  chromeVersion: string = hostProcess().chromeVersion,
): Record<UserAgentPreset, string> {
  const version = chromeVersion;
  const major = chromeMajor(chromeVersion);
  return {
    'chrome-win':
      `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`,
    'edge-win':
      `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36 Edg/${major}.0.0.0`,
    'firefox-win':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0',
    'safari-mac':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  };
}

/**
 * Default identity mirrors the Electron baseline for the host platform
 * (kept for callers that want the platform-native string).
 */
export function defaultUserAgent(
  platform: string = hostProcess().platform,
  chromeVersion: string = hostProcess().chromeVersion,
): string {
  return `Mozilla/5.0 (${platformToken(platform)}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`;
}

/** Resolution: account override → global default → chrome-win preset. */
export function resolveUserAgent(
  account: Pick<Account, 'userAgent'>,
  config: Pick<Config, 'defaultUserAgent'>,
  chromeVersion?: string,
): string {
  return (
    account.userAgent ??
    config.defaultUserAgent ??
    userAgentPresets(chromeVersion)['chrome-win']
  );
}
