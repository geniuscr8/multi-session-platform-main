import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';

/**
 * Production CSP is in the renderer HTML. In dev we additionally allow the
 * Vite HMR websocket/localhost origins — never in production (plan Phase 2).
 */
function devCsp(): Plugin {
  return {
    name: 'msp-dev-csp',
    apply: 'serve',
    transformIndexHtml(html: string): string {
      return html.replace(
        "connect-src 'self';",
        "connect-src 'self' ws://localhost:* http://localhost:*;",
      );
    },
  };
}

const rendererRoot = resolve(__dirname, 'src/renderer');

export default defineConfig({
  main: {
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/main/index.ts') },
      },
    },
  },
  preload: {
    build: {
      rollupOptions: {
        input: { index: resolve(__dirname, 'src/preload/index.ts') },
      },
    },
  },
  renderer: {
    // @dnd-kit is React-based; run it on Preact via the compat layer.
    resolve: {
      alias: { react: 'preact/compat', 'react-dom': 'preact/compat' },
    },
    define: {
      __BUILD_DATE__: JSON.stringify(new Date().toISOString()),
      __COMMIT_SHA__: JSON.stringify(process.env['GITHUB_SHA'] ?? 'local-dev'),
    },
    root: rendererRoot,
    plugins: [devCsp()],
    build: {
      rollupOptions: {
        input: {
          dashboard: resolve(__dirname, 'src/renderer/dashboard/index.html'),
          setup: resolve(__dirname, 'src/renderer/setup/index.html'),
          lock: resolve(__dirname, 'src/renderer/lock/index.html'),
        },
      },
    },
  },
});
