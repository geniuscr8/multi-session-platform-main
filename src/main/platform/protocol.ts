import { protocol } from 'electron';
import { FAVICON_EXTENSIONS, faviconContentType } from '../features/favicon.js';
import type { FileSystemPort } from './types.js';

/** app://favicons/<partitionKey> scheme (plan Phase 10). */
export const FAVICON_SCHEME = 'app';

export function registerPrivilegedSchemes(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: FAVICON_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true },
    },
  ]);
}

export function createFaviconProtocol(faviconsDir: string, fs: FileSystemPort): void {
  protocol.handle(FAVICON_SCHEME, async (request) => {
    try {
      const url = new URL(request.url);
      if (url.hostname !== 'favicons') return new Response('Not found', { status: 404 });
      const partitionKey = url.pathname.replace(/^\//, '');
      if (!/^[0-9a-f]{32}$/.test(partitionKey)) {
        return new Response('Not found', { status: 404 });
      }
      for (const ext of FAVICON_EXTENSIONS) {
        const path = `${faviconsDir}/${partitionKey}.${ext}`;
        if (await fs.exists(path)) {
          const bytes = await fs.readBytes(path);
          const body = bytes as unknown as ConstructorParameters<typeof Response>[0];
          return new Response(body, {
            headers: { 'content-type': faviconContentType(ext) },
          });
        }
      }
      return new Response('Not found', { status: 404 });
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}
