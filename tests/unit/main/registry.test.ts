import { describe, expect, it } from 'vitest';
import { WindowRegistry } from '../../../src/main/windows/registry.js';
import { FakeWindow } from '../../helpers/fakes.js';

function makeWindow(): FakeWindow {
  return new FakeWindow({ width: 800, height: 600, title: 't' });
}

describe('window registry (plan Phase 6)', () => {
  it('stores, lists, and removes windows on close', () => {
    const registry = new WindowRegistry();
    const win = makeWindow();
    registry.set('a', win);
    expect(registry.get('a')).toBe(win);
    expect(registry.list()).toEqual(['a']);
    win.close();
    expect(registry.get('a')).toBeUndefined();
    expect(registry.size()).toBe(0);
  });

  it('closeAll closes every open window', () => {
    const registry = new WindowRegistry();
    const a = makeWindow();
    const b = makeWindow();
    registry.set('a', a);
    registry.set('b', b);
    registry.closeAll();
    expect(a.closed).toBe(true);
    expect(b.closed).toBe(true);
    expect(registry.size()).toBe(0);
  });
});
