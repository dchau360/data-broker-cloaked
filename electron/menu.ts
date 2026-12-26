import { Menu, type MenuItemConstructorOptions, app } from 'electron';
import { type AppRoute, ROUTES } from '../shared/ipc';

export interface MenuActions {
  navigate(route: AppRoute): void;
  runScan(): void;
}

export function installApplicationMenu({ navigate, runScan }: MenuActions): void {
  const isMac = process.platform === 'darwin';
  const settings: MenuItemConstructorOptions = {
    label: 'Settings…',
    accelerator: 'CmdOrCtrl+,',
    click: () => navigate(ROUTES.settings),
  };
  const go = (label: string, route: AppRoute, key: number): MenuItemConstructorOptions => ({
    label,
    accelerator: `CmdOrCtrl+${key}`,
    click: () => navigate(route),
  });

  const appMenu: MenuItemConstructorOptions = {
    label: 'Cloaked Desktop',
    submenu: [
      { role: 'about', label: 'About Cloaked Desktop' },
      { type: 'separator' },
      settings,
      { type: 'separator' },
      { role: 'services' },
      { type: 'separator' },
      { role: 'hide', label: 'Hide Cloaked Desktop' },
      { role: 'hideOthers' },
      { role: 'unhide' },
      { type: 'separator' },
      { role: 'quit', label: 'Quit Cloaked Desktop' },
    ],
  };

  const template: MenuItemConstructorOptions[] = [
    ...(isMac ? [appMenu] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Quick Search', accelerator: 'CmdOrCtrl+K', click: () => navigate(ROUTES.quickSearch) },
        { label: 'Run Exposure Scan', accelerator: 'CmdOrCtrl+Shift+S', click: runScan },
        { type: 'separator' },
        ...(isMac ? [] : [settings]),
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        go('Dashboard', ROUTES.dashboard, 1),
        go('Data Brokers', ROUTES.brokers, 2),
        go('Aliases', ROUTES.aliases, 3),
        go('Dark Web', ROUTES.darkWeb, 4),
        go('Call & Text Guard', ROUTES.callGuard, 5),
        go('Quick Lookup', ROUTES.lookup, 6),
        { type: 'separator' },
        ...(app.isPackaged ? [] : [{ role: 'reload' } as const, { role: 'toggleDevTools' } as const]),
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
