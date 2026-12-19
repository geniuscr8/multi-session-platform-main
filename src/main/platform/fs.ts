import { promises as fsp } from 'node:fs';
import type { FileSystemPort } from './types.js';

export function createFileSystemAdapter(): FileSystemPort {
  return {
    readText: (path) => fsp.readFile(path, 'utf8'),
    writeText: (path, data) => fsp.writeFile(path, data, 'utf8'),
    readBytes: async (path) => new Uint8Array(await fsp.readFile(path)),
    writeBytes: (path, data) => fsp.writeFile(path, data),
    appendText: (path, data) => fsp.appendFile(path, data, 'utf8'),
    appendBytes: (path, data) => fsp.appendFile(path, data),
    fileSize: async (path) => (await fsp.stat(path)).size,
    rename: (from, to) => fsp.rename(from, to),
    mkdir: async (path) => {
      await fsp.mkdir(path, { recursive: true });
    },
    exists: async (path) => {
      try {
        await fsp.access(path);
        return true;
      } catch {
        return false;
      }
    },
    remove: async (path) => {
      await fsp.rm(path, { force: true });
    },
    removeRecursive: async (path) => {
      await fsp.rm(path, { recursive: true, force: true });
    },
    readdir: async (path) => fsp.readdir(path),
    stat: async (path) => {
      const info = await fsp.stat(path);
      return { size: info.size, mtimeMs: info.mtimeMs };
    },
    syncFile: async (path) => {
      const handle = await fsp.open(path, 'r+');
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
    },
  };
}
