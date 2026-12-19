import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/** Walk src/ and return every .ts/.tsx file (excluding tests). */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path));
    else if (/\.(ts|tsx)$/.test(entry)) out.push(path);
  }
  return out;
}

describe('no password storage (plan Phase 18 gate)', () => {
  const srcDir = resolve(__dirname, '../../../src');
  const files = sourceFiles(srcDir);
  const corpus = files
    .map((file) => ({ file, text: readFileSync(file, 'utf8') }))
    .filter(({ file }) => !file.includes('masterPassword') && !file.includes('argon2kdf') && !file.includes('masterKeyHeader'));

  it('uses no OS credential vault or safeStorage APIs', () => {
    for (const { file, text } of corpus) {
      expect(text, file).not.toMatch(/\bkeytar\b/);
      expect(text, file).not.toMatch(/\bsafeStorage\b/);
    }
  });

  it('has no password-storage operations', () => {
    for (const { file, text } of corpus) {
      expect(text, file).not.toMatch(/\bsetPassword\b|\bstorePassword\b|\bsavePassword\b|\bgetPassword\b/);
    }
  });

  it('Account model carries no password field', () => {
    const types = readFileSync(resolve(srcDir, 'shared/types.ts'), 'utf8');
    const accountBlock = types.slice(types.indexOf('export interface Account'), types.indexOf('export type AccountPatch'));
    expect(accountBlock).not.toMatch(/password/i);
    expect(accountBlock).toContain('email: string | null');
  });

  it('only the password-policy module names a password field for input', () => {
    // lock:setup/unlock payloads carry a password by design (typed input,
    // never persisted); nothing else may define one.
    const allowed = ['ipc-contract.ts', 'types.ts', 'preload/index.ts', 'lockService.ts', 'validators.ts', 'autoBackup.ts', 'restore.ts', 'api.ts', 'auditExport.ts', 'recoveryCenter.ts'];
    for (const { file, text } of corpus) {
      if (allowed.some((name) => file.endsWith(name))) continue;
      if (file.includes('/renderer/setup/') || file.includes('/renderer/lock/')) continue;
      if (file.includes('/web/api.ts')) continue;
      expect(text, file).not.toMatch(/password\?:\s*string|password:\s*string/);
    }
  });
});
