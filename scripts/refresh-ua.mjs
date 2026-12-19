#!/usr/bin/env node
/**
 * UA preset refresh helper (plan Phase 34): fetches the current stable
 * Chrome and Firefox versions and prints suggested preset strings for
 * manual review. Never writes files and never commits automatically.
 * Usage: node scripts/refresh-ua.mjs
 */
import { pathToFileURL } from 'node:url';

export const CURRENT_PRESETS = {
  chromeVersion: '140.0.7339.0',
  firefoxVersion: '140.0',
};

export function parseChromeVersion(payload) {
  // chromiumdash fetch_releases shape: [{ version: "140.0.7339.0", ... }]
  if (Array.isArray(payload) && payload.length > 0) {
    const first = payload[0];
    if (first && typeof first.version === 'string') return first.version;
  }
  // versionhistory shape: { versions: [{ version: ... }] }
  if (
    payload &&
    typeof payload === 'object' &&
    Array.isArray(payload.versions) &&
    payload.versions.length > 0 &&
    typeof payload.versions[0].version === 'string'
  ) {
    return payload.versions[0].version;
  }
  return null;
}

export function parseFirefoxVersion(payload) {
  if (
    payload &&
    typeof payload === 'object' &&
    typeof payload.LATEST_FIREFOX_VERSION === 'string'
  ) {
    return payload.LATEST_FIREFOX_VERSION;
  }
  return null;
}

export function suggestedPresets(chromeVersion, firefoxVersion) {
  const major = chromeVersion.split('.')[0] || '140';
  return {
    'chrome-win': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36`,
    'edge-win': `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeVersion} Safari/537.36 Edg/${major}.0.0.0`,
    'firefox-win': `Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:${firefoxVersion}) Gecko/20100101 Firefox/${firefoxVersion}`,
    'safari-mac':
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15',
  };
}

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${url}`);
  return response.json();
}

export async function main() {
  const chrome = parseChromeVersion(
    await fetchJson('https://chromiumdash.appspot.com/fetch_releases?channel=Stable&platform=Windows&num=1'),
  );
  const firefox = parseFirefoxVersion(
    await fetchJson('https://product-details.mozilla.org/1.0/firefox_versions.json'),
  );
  if (chrome === null || firefox === null) {
    console.error('refresh-ua: could not parse current browser versions');
    process.exitCode = 1;
    return;
  }
  const suggested = suggestedPresets(chrome, firefox);
  console.log(`Current presets: Chrome ${CURRENT_PRESETS.chromeVersion}, Firefox ${CURRENT_PRESETS.firefoxVersion}`);
  console.log(`Latest available: Chrome ${chrome}, Firefox ${firefox}`);
  console.log('');
  for (const [name, ua] of Object.entries(suggested)) {
    console.log(`${name}: ${ua}`);
  }
  if (chrome === CURRENT_PRESETS.chromeVersion && firefox === CURRENT_PRESETS.firefoxVersion) {
    console.log('\nPresets are up to date.');
  } else {
    console.log('\nReview the suggested strings, update userAgentPresets() in src/main/features/userAgent.ts, and commit the change separately.');
  }
}

const isMain =
  typeof process.argv[1] === 'string' &&
  import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  await main();
}
