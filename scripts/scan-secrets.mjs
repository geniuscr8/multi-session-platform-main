#!/usr/bin/env node
/**
 * Secret scan (plan Phase 20): fail when common credential patterns are
 * found in the given paths. Usage: node scripts/scan-secrets.mjs [paths...]
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const roots = process.argv.slice(2).length > 0 ? process.argv.slice(2) : ['src', 'tests'];
const PATTERNS = [
  ['private key header', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{30,}\b/],
  ['Anthropic key', /\bsk-ant-[A-Za-z0-9_-]{20,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z\-_]{20,}\b/],
  ['Slack token', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
];

function walk(path, out) {
  const stat = statSync(path);
  if (stat.isDirectory()) {
    for (const entry of readdirSync(path)) {
      if (entry === 'node_modules' || entry === '.git') continue;
      walk(join(path, entry), out);
    }
  } else if (/\.(ts|tsx|js|mjs|json|md|yml|yaml)$/.test(path)) {
    out.push(path);
  }
  return out;
}

let failed = false;
for (const rootPath of roots) {
  let files;
  try {
    files = walk(rootPath, []);
  } catch {
    continue;
  }
  for (const file of files) {
    const text = readFileSync(file, 'utf8');
    for (const [name, pattern] of PATTERNS) {
      if (pattern.test(text)) {
        console.error(`scan-secrets: ${name} pattern found in ${file}`);
        failed = true;
      }
    }
  }
}
if (failed) process.exit(1);
console.log('scan-secrets: clean');
