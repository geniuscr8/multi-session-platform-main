/**
 * Master password policy (plan §7.5): 12–1024 characters, at least one
 * letter and one digit, NFC-normalized before KDF input.
 */
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 1024;

export function normalizePassword(password: string): string {
  return password.normalize('NFC');
}

export function checkPasswordPolicy(
  password: string,
): { ok: true } | { ok: false; code: 'LOCK_PASSWORD_WEAK' } {
  const normalized = normalizePassword(password);
  if (normalized.length < PASSWORD_MIN || normalized.length > PASSWORD_MAX) {
    return { ok: false, code: 'LOCK_PASSWORD_WEAK' };
  }
  if (!/[A-Za-z]/.test(normalized) || !/[0-9]/.test(normalized)) {
    return { ok: false, code: 'LOCK_PASSWORD_WEAK' };
  }
  return { ok: true };
}
