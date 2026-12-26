import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { BrowserWindow, Menu, Notification, Tray, app, dialog, ipcMain, session, shell } from 'electron';
import { APP_DIR_NAME } from '../core/paths';
import { CloakedService } from '../core/service';
import { plural } from '../core/util';
import {
  type AppRoute,
  EVENT_CHANNELS,
  type InvokeMethod,
  ROUTES,
  SERVICE_METHODS,
  type ServiceMethod,
  invokeChannel,
} from '../shared/ipc';
import type { EmailDraftInput, EmailSendInput, ReportSaveResult, ScanResult } from '../shared/types';
import { watchDatabase } from './db-watcher';
import { type GuidedBrowser, createGuidedBrowser } from './guided-browser';
import { getMcpSetupInfo } from './mcp-setup';
import { installApplicationMenu } from './menu';
import { saveSmtpSettings, sendEmailOptOutSmtp, testSmtpConnection } from './smtp';
import { createTrayIcon } from './tray-icon';

/** These replace the whole database or record what the user just told us, so what they write is not news to announce. */
const UNANNOUNCED: ServiceMethod[] = ['resetToFresh', 'loadDemoData', 'recordManualCheck'];
/** These erase everything, which includes what the guided browser remembers. */
const ERASING: ServiceMethod[] = ['resetToFresh', 'loadDemoData'];
const RESCAN_CHECK_MS = 15 * 60_000;
const DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL;

// Before anything reads a path: userData must match core/paths.ts.
app.setName(APP_DIR_NAME);

let service: CloakedService;
let mainWindow: BrowserWindow | undefined;
let guidedBrowser: GuidedBrowser;
let tray: Tray | undefined;
let isQuitting = false;

// ---------------------------------------------------------------- Window

function createWindow(): BrowserWindow {
  const window = new BrowserWindow({
    title: 'Cloaked Desktop',
    width: 1340,
    height: 860,
    minWidth: 1024,
    minHeight: 680,
    show: false,
    backgroundColor: '#0A0B0F',
    ...(process.platform === 'darwin' && {
      titleBarStyle: 'hiddenInset' as const,
      trafficLightPosition: { x: 18, y: 18 },
    }),
    webPreferences: {
      preload: join(import.meta.dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  window.once('ready-to-show', () => window.show());
  // On macOS the app lives on in the menu bar, so closing only hides the window.
  window.on('close', (event) => {
    if (process.platform === 'darwin' && !isQuitting) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on('closed', () => {
    mainWindow = undefined;
    guidedBrowser.close();
  });

  // The window shows only this app; web links open in the browser.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());

  void (DEV_SERVER_URL
    ? window.loadURL(DEV_SERVER_URL)
    : window.loadFile(join(import.meta.dirname, '..', 'dist', 'index.html')));
  return window;
}

function showWindow(): BrowserWindow {
  mainWindow ??= createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  // A new window shows itself once it has painted.
  if (!mainWindow.webContents.isLoading()) mainWindow.show();
  mainWindow.focus();
  return mainWindow;
}

function send(channel: string, ...args: unknown[]): void {
  mainWindow?.webContents.send(channel, ...args);
}

function navigate(route: AppRoute): void {
  const { webContents } = showWindow();
  const go = () => send(EVENT_CHANNELS.navigate, route);
  if (webContents.isLoading()) webContents.once('did-finish-load', go);
  else go();
}

/**
 * Lets the UI run the scan if it is visible, so it can show progress; otherwise scans in the background.
 * Without a profile there is nothing to scan for, so the window opens on its setup instead.
 */
function runScan(): void {
  if (!service.getProfile().isConfigured) {
    navigate(ROUTES.dashboard);
    return;
  }
  if (mainWindow?.isVisible() && !mainWindow.webContents.isLoading()) {
    send(EVENT_CHANNELS.triggerScan);
  } else {
    inBackground('Exposure scan', scanWithProgress());
  }
}

const scanWithProgress = (): Promise<ScanResult> =>
  service.runExposureScan({ onProgress: (progress) => send(EVENT_CHANNELS.scanProgress, progress) });

/** Follows a check that nobody waits for. It can fail when the profile changes or the app quits in the meantime. */
function inBackground(name: string, check: Promise<unknown>): void {
  check.then(onDataChanged).catch((error: unknown) => {
    if (!isQuitting) console.error(`${name} did not finish:`, error);
  });
}

// ---------------------------------------------------------------- Tray & notifications

function refreshTray(): void {
  if (!tray) return;
  const { isProfileConfigured, privacyScore, actionRequiredCount } = service.getOverview();
  tray.setToolTip(
    isProfileConfigured
      ? `Cloaked Desktop – Privacy score ${privacyScore}, ${actionRequiredCount} need action`
      : 'Cloaked Desktop – Profile not set up',
  );
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: isProfileConfigured ? `Privacy Score: ${privacyScore}/100` : 'Set Up Protected Profile',
        click: () => navigate(ROUTES.dashboard),
      },
      { label: `Action Required: ${actionRequiredCount}`, click: () => navigate(ROUTES.brokers) },
      { type: 'separator' },
      { label: 'Run Exposure Scan', click: runScan },
      { label: 'Open Cloaked Desktop', click: () => showWindow() },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]),
  );
}

// Keeps notifications reachable: a collected notification loses its click handler.
const shownNotifications = new Set<Notification>();

function notify(title: string, body: string, route: AppRoute): void {
  const notification = new Notification({ title, body });
  shownNotifications.add(notification);
  notification.on('click', () => {
    shownNotifications.delete(notification);
    navigate(route);
  });
  notification.on('close', () => shownNotifications.delete(notification));
  notification.show();
}

let alertCursor = { brokerEvents: 0, spamEvents: 0 };

/** Announces what was recorded since the last call, whether by this app or by the MCP server. */
function notifyAlerts(): void {
  const { exposures, relistings, blockedSpam, cursor } = service.alertsSince(alertCursor);
  alertCursor = cursor;
  const { desktopNotifications, relistAlerts } = service.getMonitoringSettings();
  if (!desktopNotifications || !Notification.isSupported()) return;

  const names = (events: { brokerName: string }[]) => events.map((e) => e.brokerName).join(', ');
  if (exposures.length) {
    notify(`${plural(exposures.length, 'new exposure')} found`, names(exposures), ROUTES.brokers);
  }
  if (relistings.length && relistAlerts) {
    notify('Your data has reappeared', names(relistings), ROUTES.brokers);
  }
  const [spam] = blockedSpam;
  if (spam) {
    notify(
      blockedSpam.length > 1
        ? `${blockedSpam.length} calls and texts blocked`
        : `Spam ${spam.kind === 'call' ? 'call' : 'text'} blocked`,
      blockedSpam.length > 1 ? blockedSpam.map((e) => e.callerLabel).join(', ') : `${spam.callerLabel} · ${spam.fromNumber}`,
      ROUTES.callGuard,
    );
  }
}

/** Runs after every change to the database, made here or by the MCP server. */
function onDataChanged(): void {
  send(EVENT_CHANNELS.dataChanged);
  guidedBrowser.refresh();
  refreshTray();
  notifyAlerts();
}

// ---------------------------------------------------------------- IPC

async function exportReportToFile(format: unknown): Promise<ReportSaveResult> {
  const report = service.exportReport(format as 'json' | 'html');
  const options: Electron.SaveDialogOptions = {
    title: 'Export Privacy Report',
    defaultPath: join(app.getPath('documents'), report.filename),
    filters: [{ name: report.format === 'html' ? 'HTML Document' : 'JSON', extensions: [report.format] }],
  };
  const { canceled, filePath } = await (mainWindow
    ? dialog.showSaveDialog(mainWindow, options)
    : dialog.showSaveDialog(options));
  if (canceled || !filePath) return { saved: false };
  await writeFile(filePath, report.content, { mode: 0o600 });
  return { saved: true, filePath };
}

/** The address may come from a broker the user added, so only web pages over HTTPS are passed to the system. */
async function openExternalUrl(url: unknown): Promise<{ opened: boolean }> {
  const parsed = typeof url === 'string' && URL.canParse(url) ? new URL(url) : undefined;
  if (parsed?.protocol !== 'https:') throw new Error('Only https:// links can be opened');
  await shell.openExternal(parsed.href);
  return { opened: true };
}

/** Opens a draft for the user to review and send. Whether they do is theirs to confirm. */
async function openMailtoOptOut(
  brokerId: unknown,
  overrideTo: unknown,
  input: unknown,
): Promise<{ opened: boolean; to: string }> {
  const { to, mailtoUrl } = service.prepareMailtoOptOut(
    brokerId as string,
    overrideTo as string | undefined,
    input as EmailDraftInput | undefined,
  );
  if (new URL(mailtoUrl).protocol !== 'mailto:') throw new Error('Only mailto: links can be opened as email');
  await shell.openExternal(mailtoUrl);
  return { opened: true, to };
}

function registerIpc(): void {
  const handle = (method: InvokeMethod, run: (...args: unknown[]) => unknown) =>
    ipcMain.handle(invokeChannel(method), (_event, ...args) => run(...args));

  for (const [name, access] of Object.entries(SERVICE_METHODS)) {
    const method = name as ServiceMethod;
    // The service validates its arguments, so they can be passed on as they are.
    const call = (method === 'runExposureScan' ? scanWithProgress : service[method].bind(service)) as (
      ...args: unknown[]
    ) => unknown;
    handle(method, async (...args) => {
      const result = await call(...args);
      if (UNANNOUNCED.includes(method)) alertCursor = service.alertCursor();
      if (ERASING.includes(method)) await guidedBrowser.clearData();
      if (access === 'write') onDataChanged();
      return result;
    });
  }
  handle('exportReportToFile', exportReportToFile);
  handle('getMcpSetupInfo', () => getMcpSetupInfo(service.dbPath));
  handle('openExternalUrl', openExternalUrl);
  handle('openGuidedBrowser', (input) => guidedBrowser.open(input));
  handle('openMailtoOptOut', openMailtoOptOut);
  handle('testSmtpConnection', () => testSmtpConnection(service));
  handle('saveSmtpSettings', (input) => {
    const settings = saveSmtpSettings(service, input);
    onDataChanged();
    return settings;
  });
  handle('sendEmailOptOutSmtp', async (brokerId, overrideTo, input) => {
    const result = await sendEmailOptOutSmtp(
      service,
      brokerId as string,
      overrideTo as string | undefined,
      input as EmailSendInput | undefined,
    );
    onDataChanged();
    return result;
  });
}

// ---------------------------------------------------------------- Lifecycle

function runDueRescan(): void {
  if (!service.isRescanDue()) return;
  inBackground('Scheduled re-check', service.runRescanCheck());
}

function start(): void {
  service = new CloakedService();
  alertCursor = service.alertCursor();

  // The UI needs no browser permissions beyond copying to the clipboard.
  session.defaultSession.setPermissionRequestHandler((_contents, permission, callback) =>
    callback(permission === 'clipboard-sanitized-write'),
  );

  guidedBrowser = createGuidedBrowser({
    service,
    devServerUrl: DEV_SERVER_URL,
    onRecorded: () => {
      alertCursor = service.alertCursor();
      onDataChanged();
    },
  });
  registerIpc();
  installApplicationMenu({ navigate, runScan });
  tray = new Tray(createTrayIcon());
  refreshTray();
  mainWindow = createWindow();

  const stopWatching = watchDatabase(service, onDataChanged);
  runDueRescan();
  const rescanTimer = setInterval(runDueRescan, RESCAN_CHECK_MS);

  app.on('activate', () => showWindow());
  app.on('second-instance', () => showWindow());
  app.on('will-quit', () => {
    stopWatching();
    clearInterval(rescanTimer);
    service.close();
  });
}

if (app.requestSingleInstanceLock()) {
  app.on('before-quit', () => {
    isQuitting = true;
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app
    .whenReady()
    .then(start)
    .catch((error: unknown) => {
      dialog.showErrorBox('Cloaked Desktop could not start', error instanceof Error ? error.message : String(error));
      app.exit(1);
    });
} else {
  app.quit();
}
