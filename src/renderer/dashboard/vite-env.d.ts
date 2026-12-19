import type { Api } from '../../shared/types.js';

declare global {
  const __BUILD_DATE__: string;
  const __COMMIT_SHA__: string;

  interface Window {
    api: Api;
  }
}

export {};
