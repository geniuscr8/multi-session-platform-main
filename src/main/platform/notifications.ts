import { Notification } from 'electron';
import type { SystemNotificationPort } from './types.js';

export function createNotificationAdapter(): SystemNotificationPort {
  return {
    show(title, body, onClick) {
      if (!Notification.isSupported()) return false;
      const notification = new Notification({ title, body });
      notification.once('click', onClick);
      notification.show();
      return true;
    },
  };
}
