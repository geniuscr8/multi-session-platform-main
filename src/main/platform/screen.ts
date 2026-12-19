import { screen } from 'electron';
import type { ScreenPort } from './types.js';

export function createScreenAdapter(): ScreenPort {
  return {
    getAllDisplays: () => screen.getAllDisplays(),
    getPrimaryDisplay: () => screen.getPrimaryDisplay(),
    getCursorScreenPoint: () => screen.getCursorScreenPoint(),
  };
}
