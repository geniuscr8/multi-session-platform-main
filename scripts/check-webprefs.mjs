#!/usr/bin/env node
/**
 * WebPreferences check (plan Phase 20): the only `new BrowserWindow(`
 * call site allowed in src/main is the platform factory, and it must
 * lock in the §4.1 settings. Usage: node scripts/check-webprefs.mjs [srcDir]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'src/main';
const REQUIRED = [
  'contextIsolation: true',
  'nodeIntegration: false',
  'sandbox: true',
  'webviewTag: false',
];
const FORBIDDEN = ['webSecurity: false', 'nodeIntegration: true', 'contextIsolation: false'];

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (entry.endsWith('.ts')) out.push(path);
  }
  return out;
}

let failed = false;
for (const file of walk(root)) {
  const text = readFileSync(file, 'utf8');
  if (!text.includes('new BrowserWindow(')) continue;
  if (!file.endsWith('platform/windowFactory.ts')) {
    console.error(`check-webprefs: ${file} creates a BrowserWindow outside the platform factory`);
    failed = true;
    continue;
  }
  for (const required of REQUIRED) {
    if (!text.includes(required)) {
      console.error(`check-webprefs: ${file} is missing "${required}"`);
      failed = true;
    }
  }
  for (const forbidden of FORBIDDEN) {
    if (text.includes(forbidden)) {
      console.error(`check-webprefs: ${file} contains forbidden "${forbidden}"`);
      failed = true;
    }
  }
}
if (failed) process.exit(1);
console.log('check-webprefs: BrowserWindow settings OK');
