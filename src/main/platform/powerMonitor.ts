import { powerMonitor } from 'electron';
import type { PowerPort } from './types.js';

export function createPowerAdapter(): PowerPort {
  return {
    getIdleTimeSeconds: () => powerMonitor.getSystemIdleTime(),
    onSuspend: (cb) => {
      powerMonitor.on('suspend', cb);
    },
    onResume: (cb) => {
      powerMonitor.on('resume', cb);
    },
  };
}
