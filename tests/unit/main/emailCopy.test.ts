import { describe, expect, it } from 'vitest';
import { EmailCopyService } from '../../../src/main/features/emailCopy.js';
import { FakeClipboard } from '../../helpers/fakes.js';

function make() {
  const clipboard = new FakeClipboard();
  const scheduled: Array<() => void> = [];
  const service = new EmailCopyService({
    clipboard,
    scheduler: {
      setTimeout: (fn) => {
        scheduled.push(fn);
        return scheduled.length;
      },
      clearTimeout: () => undefined,
    },
  });
  return { clipboard, scheduled, service };
}

const tick = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
};

describe('copy email with auto-clear (plan Phase 18)', () => {
  it('copies and clears after the timer when unchanged', async () => {
    const { clipboard, scheduled, service } = make();
    await service.copy('user@example.com');
    expect(clipboard.text).toBe('user@example.com');
    expect(scheduled).toHaveLength(1);
    scheduled[0]?.();
    await tick();
    expect(clipboard.text).toBe('');
  });

  it('does not clear when the user copied something else meanwhile', async () => {
    const { clipboard, scheduled, service } = make();
    await service.copy('user@example.com');
    clipboard.text = 'something else';
    scheduled[0]?.();
    await tick();
    expect(clipboard.text).toBe('something else');
  });

  it('a second copy supersedes the pending clear value', async () => {
    const { clipboard, scheduled, service } = make();
    await service.copy('first@example.com');
    await service.copy('second@example.com');
    scheduled[0]?.();
    await tick();
    expect(clipboard.text).toBe('second@example.com');
    scheduled[1]?.();
    await tick();
    expect(clipboard.text).toBe('');
  });
});
