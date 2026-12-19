import { Menu, Tray, nativeImage } from 'electron';
import type { TrayHandle, TrayMenuItemLike, TrayPort } from './types.js';

function buildMenu(items: TrayMenuItemLike[]): Electron.Menu {
  return Menu.buildFromTemplate(
    items.map((item) =>
      item.type === 'separator'
        ? { type: 'separator' as const }
        : {
            label: item.label ?? '',
            ...(item.enabled !== undefined ? { enabled: item.enabled } : {}),
            ...(item.submenu !== undefined ? { submenu: buildMenu(item.submenu) } : {}),
            ...(item.click !== undefined ? { click: item.click } : {}),
          },
    ),
  );
}

export function createTrayAdapter(): TrayPort {
  return {
    create(iconPath, tooltip) {
      const image = nativeImage.createFromPath(iconPath);
      const tray = new Tray(image);
      tray.setToolTip(tooltip);
      const handle: TrayHandle = {
        setToolTip: (text) => tray.setToolTip(text),
        setContextMenu: (items) => tray.setContextMenu(buildMenu(items)),
        onClick: (cb) => {
          tray.on('click', cb);
        },
        destroy: () => tray.destroy(),
      };
      return handle;
    },
  };
}
