import { resolve } from 'node:path';
import { defineConfig } from 'vite';

/**
 * Plain-Vite (non-Electron) build for the web companion target.
 * Serves the same dashboard renderer with the in-browser Api adapter.
 */
export default defineConfig({
  // @dnd-kit is React-based; run it on Preact via the compat layer.
  resolve: {
    alias: { react: 'preact/compat', 'react-dom': 'preact/compat' },
  },
  root: resolve(import.meta.dirname, 'src/renderer/web'),
  server: { host: '127.0.0.1', port: 5173, strictPort: true },
  preview: { host: '127.0.0.1', port: 5173, strictPort: true },
  build: {
    outDir: resolve(import.meta.dirname, 'dist-web'),
    emptyOutDir: true,
  },
});
