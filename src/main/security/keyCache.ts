import { deriveStoreKey, zeroize } from './keyHierarchy.js';

/**
 * In-memory key material (plan §7.5): the ARK and HKDF-derived store keys
 * exist only here, only while unlocked, and are zeroed on lock.
 */
export class KeyCache {
  private ark: Uint8Array | null = null;
  private readonly derived = new Map<string, Uint8Array>();

  setArk(ark: Uint8Array): void {
    this.clear();
    this.ark = ark.slice();
  }

  isUnlocked(): boolean {
    return this.ark !== null;
  }

  /** Copy of the ARK, or null when locked. */
  getArk(): Uint8Array | null {
    return this.ark === null ? null : this.ark.slice();
  }

  /** Derived store key by HKDF label; throws when locked. */
  getStoreKey(label: string): Uint8Array {
    if (this.ark === null) {
      throw new Error('key cache is locked');
    }
    let key = this.derived.get(label);
    if (key === undefined) {
      key = deriveStoreKey(this.ark, label);
      this.derived.set(label, key);
    }
    return key.slice();
  }

  /** Zero all key material (best effort; JS strings/objects may linger). */
  clear(): void {
    if (this.ark !== null) zeroize(this.ark);
    for (const key of this.derived.values()) zeroize(key);
    this.derived.clear();
    this.ark = null;
  }
}
