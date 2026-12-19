#!/usr/bin/env node
/**
 * CSP check (plan Phase 20): every built renderer page must carry a
 * strict CSP meta tag and must not contain `unsafe-eval`.
 * Usage: node scripts/check-csp.mjs [outDir]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2] ?? 'out/renderer';

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...walk(path));
    else if (entry === 'index.html') out.push(path);
  }
  return out;
}

let files;
try {
  files = walk(root);
} catch {
  console.error(`check-csp: cannot read ${root} (run the build first)`);
  process.exit(1);
}
if (files.length < 3) {
  console.error(`check-csp: expected dashboard/setup/lock pages, found ${files.length}`);
  process.exit(1);
}

let failed = false;
for (const file of files) {
  const html = readFileSync(file, 'utf8');
  const match = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html);
  if (match === null) {
    console.error(`check-csp: ${file} has no CSP meta tag`);
    failed = true;
    continue;
  }
  const csp = match[1];
  if (csp.includes('unsafe-eval')) {
    console.error(`check-csp: ${file} CSP contains unsafe-eval`);
    failed = true;
  }
  if (!/script-src\s+'self'/.test(csp)) {
    console.error(`check-csp: ${file} CSP must restrict script-src to 'self'`);
    failed = true;
  }
  if (!/default-src\s+'self'/.test(csp)) {
    console.error(`check-csp: ${file} CSP must restrict default-src to 'self'`);
    failed = true;
  }
}
if (failed) process.exit(1);
console.log(`check-csp: ${files.length} renderer pages OK`);
