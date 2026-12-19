import { clipboard } from 'electron';
import type { ClipboardPort } from './types.js';

export function createClipboardAdapter(): ClipboardPort {
  return {
    writeText: (text) => clipboard.writeText(text),
    readText: () => clipboard.readText(),
  };
}
