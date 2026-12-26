/**
 * A visible browser window for a broker's page, driven by the user. The window's own page is the toolbar; the
 * broker's page is a separate, sandboxed view below it, without a preload script and in a session of its own.
 * CAPTCHAs and other checks are left for the user to answer.
 */
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { BrowserWindow, WebContentsView, clipboard, ipcMain, session, shell } from 'electron';
import type { AutofillOptions, AutofillResult } from '../core/autofill';
import { mayAutoFill, parkedPageWarning } from '../core/domain-trust';
import type { CloakedService } from '../core/service';
import { nextUnsubmittedEmail, submittableEmails } from '../shared/email-submissions';
import { toChecklistProfile } from '../shared/exposed-details';
import {
  GUIDED_CHANNELS,
  GUIDED_MODES,
  GUIDED_TOOLBAR_HEIGHT,
  GUIDED_VERDICTS,
  type GuidedAction,
  type GuidedBrowserInput,
  type GuidedMode,
  type GuidedNotice,
  type GuidedState,
  type GuidedVerdict,
  isAdvancing,
} from '../shared/guided';
import type { DataBroker, ProtectedProfile } from '../shared/types';
import { autofillBasicInfo } from './guided-autofill';

/** What an open steps panel leaves of the broker's page at least. */
const MIN_PAGE_HEIGHT = 160;
const PARTITION = 'persist:cloaked-guided';
/** Chromium's code for a page load that was replaced by another one. */
const ERR_ABORTED = -3;
/** For a form that the page draws itself to appear after the page has loaded. */
const FORM_MOUNT_MS = 500;

/** `saved` names the verdict in the notice about moving on to the next broker of a queue. */
const VERDICTS: Record<GuidedVerdict, { note: string; saved: string; notice: (name: string) => string }> = {
  exposed: { note: 'Confirmed in built-in browser', saved: 'Exposed', notice: (name) => `${name} marked Exposed` },
  clear: { note: 'Verified clear in built-in browser', saved: 'Clear', notice: (name) => `${name} marked Clear` },
  in_progress: {
    note: 'Submitted opt-out in built-in browser',
    saved: 'Opt-Out Sent',
    notice: (name) => `${name} opt-out recorded`,
  },
  skipped: {
    note: 'Skipped in built-in browser — declined to share private info',
    saved: 'Skipped',
    notice: (name) => `${name} skipped, nothing shared`,
  },
  defunct: { note: 'Marked defunct in built-in browser', saved: 'Defunct', notice: (name) => `${name} marked Defunct` },
};

const protocolOf = (url: string): string => (URL.canParse(url) ? new URL(url).protocol : '');

function requireHttps(url: unknown): string {
  if (typeof url !== 'string' || protocolOf(url) !== 'https:') throw new Error('Only https:// links can be opened');
  return new URL(url).href;
}

const isSamePage = (a: string, b: string): boolean =>
  URL.canParse(a) && URL.canParse(b) && new URL(a).href === new URL(b).href;

/** The address shown in the toolbar. */
const currentUrl = ({ view, requestedUrl, loadError }: Guided): string =>
  loadError ? requestedUrl : view.webContents.getURL() || requestedUrl;

function filledNotice(verb: string, { filledCount, fields }: AutofillResult, { isDemo }: ProtectedProfile): GuidedNotice {
  const count = `${filledCount} ${isDemo ? 'sample' : 'basic'} field${filledCount === 1 ? '' : 's'}`;
  const text = `${verb} ${count} (${fields.join(', ')})`;
  return isDemo
    ? { tone: 'info', text: `Demo data, do not submit: ${text}` }
    : { tone: 'success', text, detail: 'Review the form, then submit it on the page' };
}

/** Says so if the page on screen, or the one it is being redirected to, is a domain-for-sale or parking page. */
const parkedWarningOf = (target: Guided): string | undefined => parkedPageWarning(target.redirectUrl ?? currentUrl(target));

export interface GuidedBrowserOptions {
  service: CloakedService;
  devServerUrl: string | undefined;
  /** Called after a verdict was saved. */
  onRecorded(): void;
}

export interface GuidedBrowser {
  open(input: unknown): { opened: boolean; url: string };
  /** Shows what changed in the database, or closes the window if its broker is gone. */
  refresh(): void;
  close(): void;
  /** Closes the window and forgets the cookies and site data of every broker visited. */
  clearData(): Promise<void>;
}

interface Guided {
  window: BrowserWindow;
  view: WebContentsView;
  brokerId: string;
  /** The address that was asked for, shown until the page has one of its own. */
  requestedUrl: string;
  /** Where a page load is being redirected to, until that page is on screen or the load has ended. */
  redirectUrl?: string;
  loadError?: string;
  /** Which of the broker's pages was opened last. */
  mode: GuidedMode;
  /** Replaces the broker's known search page. */
  lookupUrl?: string;
  toolbarHeight: number;
  /** The email address to fill in. Chosen by `activeEmailOf` until the user does. */
  activeEmail?: string;
  /** Counts the page loads that were started, to tell whether the page is still the same after a wait. */
  loadId: number;
  /** The last page load that was considered for automatic filling, which happens once per load at most. */
  autoFilledLoadId?: number;
  /** The last time the form was filled in, finished or not. */
  filling?: { loadId: number; done: Promise<AutofillResult> };
}

/** Several brokers to step through. The broker on screen is always the one at `index`. */
interface Queue {
  ids: string[];
  index: number;
  /** By id, so that a second verdict on the same broker does not count twice. */
  completed: Set<string>;
  done: boolean;
}

function createQueue(ids: unknown, brokerId: string): Queue {
  if (!Array.isArray(ids) || !ids.every((id) => typeof id === 'string')) throw new Error('The queue must be a list of broker ids');
  const unique = [...new Set<string>(ids)];
  const index = unique.indexOf(brokerId);
  if (index < 0) throw new Error('The broker to open must be in the queue');
  return { ids: unique, index, completed: new Set(), done: false };
}

export function createGuidedBrowser({ service, devServerUrl, onRecorded }: GuidedBrowserOptions): GuidedBrowser {
  let guided: Guided | undefined;
  let queue: Queue | undefined;

  const pageSession = session.fromPartition(PARTITION);
  // By default the user agent names this app, which would tell every broker what the visit is about.
  pageSession.setUserAgent(pageSession.getUserAgent().replace(/ cloaked-desktop\/\S+/i, ''));
  // Pages get no permissions. A mail link may open the mail app, because the user has to click it.
  pageSession.setPermissionCheckHandler(() => false);
  pageSession.setPermissionRequestHandler((_contents, permission, callback, details) =>
    callback(permission === 'openExternal' && protocolOf((details as { externalURL?: string }).externalURL ?? '') === 'mailto:'),
  );

  // -------------------------------------------------------------- State

  /** The broker's two pages. The opt-out page is its home page if the user prefers to start there. */
  function pagesOf({ brokerId, lookupUrl }: Pick<Guided, 'brokerId' | 'lookupUrl'>): Record<GuidedMode, string> {
    const links = service.getBrokerDetail(brokerId);
    return { lookup: lookupUrl ?? links.lookupUrl, opt_out: links.optOutUrl };
  }

  /**
   * The address in use for the broker: at first the one that comes next, and from then on the same one until the user
   * takes another, so that it stays the one that is in the form.
   */
  function activeEmailOf(target: Guided): string | undefined {
    const emails = submittableEmails(service.getProfile().emails);
    if (!target.activeEmail || !emails.includes(target.activeEmail)) {
      const { submittedEmails } = service.getBrokerDetail(target.brokerId).broker;
      target.activeEmail = nextUnsubmittedEmail(emails, submittedEmails) ?? emails[0];
    }
    return target.activeEmail;
  }

  function stateOf(target: Guided): GuidedState {
    const { view: { webContents: page }, brokerId, loadError } = target;
    const profile = service.getProfile();
    const { broker, lookupUrl, optOutUrl, registryOptOutUrl, domainTrust } = service.getBrokerDetail(brokerId);
    return {
      brokerId,
      brokerName: broker.name,
      queue: queue && {
        index: queue.index,
        total: queue.ids.length,
        completedCount: queue.completed.size,
        done: queue.done,
      },
      removalTier: broker.removalTier,
      requiredInfoToRemove: broker.requiredInfoToRemove,
      status: broker.status,
      profile: toChecklistProfile(profile),
      profileEmails: submittableEmails(profile.emails),
      activeEmail: activeEmailOf(target) ?? null,
      submittedEmails: broker.submittedEmails,
      exposedFields: broker.exposedFields,
      exposedDataPreview: broker.exposedDataPreview,
      instructionsMd: broker.instructionsMd,
      registrySource: broker.registrySource,
      privacyEmail: broker.privacyEmail,
      trustWarning: domainTrust.warning,
      hasPublicSearch: broker.hasPublicSearch,
      lookupUrl: target.lookupUrl ?? lookupUrl,
      optOutUrl,
      isOptOutHomepage: optOutUrl !== registryOptOutUrl,
      page: target.mode,
      url: currentUrl(target),
      canGoBack: page.navigationHistory.canGoBack(),
      canGoForward: page.navigationHistory.canGoForward(),
      isLoading: page.isLoadingMainFrame(),
      parkedWarning: parkedWarningOf(target),
      loadError,
    };
  }

  /** Closes the window instead if its broker no longer exists. */
  function sendState(): void {
    if (!guided) return;
    try {
      guided.window.webContents.send(GUIDED_CHANNELS.state, stateOf(guided));
    } catch {
      guided.window.close();
    }
  }

  // -------------------------------------------------------------- Window & page

  function layout({ window, view, toolbarHeight }: Guided): void {
    const { width, height } = window.getContentBounds();
    const y = Math.max(GUIDED_TOOLBAR_HEIGHT, Math.min(toolbarHeight, height - MIN_PAGE_HEIGHT));
    view.setBounds({ x: 0, y, width, height: Math.max(0, height - y) });
  }

  function createWindow(): BrowserWindow {
    const window = new BrowserWindow({
      width: 1280,
      height: 860,
      minWidth: 1120,
      minHeight: 480,
      show: false,
      backgroundColor: '#0A0B0F',
      webPreferences: {
        preload: join(import.meta.dirname, 'guided-toolbar-preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    window.once('ready-to-show', () => window.show());
    window.on('page-title-updated', (event) => event.preventDefault());
    window.on('resize', () => guided && layout(guided));
    window.on('closed', () => {
      // A view outlives its window unless it is closed as well.
      guided?.view.webContents.close();
      guided = undefined;
      queue = undefined;
    });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    void (devServerUrl
      ? window.loadURL(new URL('guided-toolbar.html', devServerUrl).href)
      : window.loadFile(join(import.meta.dirname, '..', 'dist', 'guided-toolbar.html')));
    return window;
  }

  function load(page: Electron.WebContents, url: string): void {
    // Failures are reported by did-fail-load.
    page.loadURL(url).catch(() => {});
  }

  function goTo(target: Guided, url: string): void {
    target.requestedUrl = url;
    target.loadError = undefined;
    load(target.view.webContents, url);
  }

  function createView(): WebContentsView {
    const view = new WebContentsView({
      webPreferences: { partition: PARTITION, contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    const page = view.webContents;
    const isShown = () => guided?.view === view;

    page.setWindowOpenHandler(({ url }) => {
      if (protocolOf(url) === 'https:') load(page, url);
      return { action: 'deny' };
    });
    page.on('will-frame-navigate', (event) => {
      if (event.isMainFrame && !['https:', 'http:', 'mailto:'].includes(protocolOf(event.url))) event.preventDefault();
    });
    // Otherwise a half-filled form would silently keep the window from moving on.
    page.on('will-prevent-unload', (event) => event.preventDefault());

    const update = () => isShown() && sendState();
    page.on('did-start-navigation', ({ isMainFrame, isSameDocument }) => {
      if (isShown() && isMainFrame && !isSameDocument) {
        guided!.loadError = undefined;
        guided!.redirectUrl = undefined;
        guided!.loadId++;
      }
      update();
    });
    page.on('did-redirect-navigation', ({ url, isMainFrame }) => {
      if (!isShown() || !isMainFrame) return;
      guided!.redirectUrl = url;
      sendState();
    });
    page.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (!isShown() || !isMainFrame || code === ERR_ABORTED) return;
      guided!.requestedUrl = url;
      guided!.redirectUrl = undefined;
      guided!.loadError = description || `Error ${code}`;
      sendState();
    });
    page.on('render-process-gone', () => {
      if (!isShown()) return;
      guided!.loadError = 'The page crashed';
      sendState();
    });
    page.on('did-navigate', (_event, url) => {
      if (!isShown()) return;
      guided!.redirectUrl = undefined;
      // Back and Forward lead from one of the pages to the other as well.
      try {
        const pages = pagesOf(guided!);
        const shown = GUIDED_MODES.filter((mode) => isSamePage(url, pages[mode]));
        if (shown.length === 1) guided!.mode = shown[0]!;
      } catch {
        // The broker is gone, which sendState() deals with.
      }
      sendState();
    });
    page.on('did-navigate-in-page', update);
    page.on('did-start-loading', update);
    page.on('did-finish-load', () => {
      // Nobody asked for it, so a failure is not worth a message. The button is still there, and reports its own.
      if (isShown()) autoFillOnLoad(guided!).catch(() => {});
    });
    page.on('did-stop-loading', () => {
      if (isShown()) guided!.redirectUrl = undefined;
      update();
    });
    return view;
  }

  function open(input: unknown): { opened: boolean; url: string } {
    const { brokerId, mode = 'lookup', lookupUrl: customLookupUrl, queueBrokerIds } = (input ?? {}) as GuidedBrowserInput;
    if (!GUIDED_MODES.includes(mode)) throw new Error(`Mode must be one of: ${GUIDED_MODES.join(', ')}`);
    const { broker } = service.getBrokerDetail(brokerId);
    const lookupUrl = customLookupUrl === undefined ? undefined : requireHttps(customLookupUrl);
    const url = requireHttps(pagesOf({ brokerId: broker.id, lookupUrl })[mode]);
    const nextQueue = queueBrokerIds === undefined ? undefined : createQueue(queueBrokerIds, broker.id);
    show(broker, mode, url, lookupUrl, nextQueue);
    return { opened: true, url };
  }

  /** Brings a broker on screen, in a window that is opened if necessary. */
  function show(
    broker: Pick<DataBroker, 'id' | 'name'>,
    mode: GuidedMode,
    url: string,
    lookupUrl: string | undefined,
    nextQueue: Queue | undefined,
  ): void {
    queue = nextQueue;
    // Another broker gets a new view, so that Back cannot lead to a page of the previous one.
    if (guided?.brokerId !== broker.id) {
      const window = guided?.window ?? createWindow();
      const previous = guided?.view;
      const view = createView();
      if (previous) window.contentView.removeChildView(previous);
      window.contentView.addChildView(view);
      // The toolbar says when it needs another height.
      const toolbarHeight = guided?.toolbarHeight ?? GUIDED_TOOLBAR_HEIGHT;
      guided = { window, view, brokerId: broker.id, requestedUrl: url, mode, toolbarHeight, loadId: 0 };
      previous?.webContents.close();
      layout(guided);
    }
    const { window } = guided;
    guided.lookupUrl = lookupUrl;
    guided.mode = mode;
    guided.activeEmail = undefined;
    window.setTitle(`Cloaked Guided Opt-Out — ${broker.name}`);
    goTo(guided, url);
    sendState();
    if (window.isMinimized()) window.restore();
    if (window.isVisible()) window.focus();
  }

  /**
   * Opens the opt-out page of the nearest broker of the queue in that direction, and returns false if there is none.
   * Brokers that were deleted in the meantime, or have no secure page, are passed over.
   */
  function step(current: Queue, direction: 1 | -1): boolean {
    for (let index = current.index + direction; index >= 0 && index < current.ids.length; index += direction) {
      let broker: DataBroker;
      let url: string;
      try {
        const detail = service.getBrokerDetail(current.ids[index]!);
        broker = detail.broker;
        url = requireHttps(detail.optOutUrl);
      } catch {
        continue;
      }
      // Brokers without a verdict are left if the user goes back from the end.
      const done = current.completed.size === current.ids.length;
      show(broker, 'opt_out', url, undefined, { ...current, index, done });
      return true;
    }
    return false;
  }

  /** Moves on after a verdict, or ends the queue if that was its last broker. */
  function advance(current: Queue, saved: string): GuidedNotice {
    if (step(current, 1)) {
      const { ids, index } = queue!;
      return { tone: 'success', text: `${saved} · Loading ${index + 1} of ${ids.length}…`, brokerId: ids[index] };
    }
    current.done = true;
    sendState();
    return {
      tone: 'success',
      text: `Queue complete — processed ${current.completed.size} of ${current.ids.length} basic brokers!`,
      detail: saved,
    };
  }

  // -------------------------------------------------------------- Filling in the form

  /** One at a time, because each run remembers in the page which fields it has found. */
  function fillPage(target: Guided, profile: ProtectedProfile, options?: Pick<AutofillOptions, 'replaceEmail'>): Promise<AutofillResult> {
    const { view, loadId, filling } = target;
    const fill = () => {
      if (target.loadId !== loadId) throw new Error('The page changed before it could be filled in');
      return autofillBasicInfo(view.webContents, profile, { ...options, emailOverride: activeEmailOf(target) });
    };
    // A run on a page that is gone may never end, so it is not waited for.
    const done = filling?.loadId === loadId ? filling.done.then(fill, fill) : fill();
    target.filling = { loadId, done };
    return done;
  }

  /** Does what the Auto-Fill button does once an opt-out page has loaded, if the page is safe. Silent unless it filled something. */
  async function autoFillOnLoad(target: Guided): Promise<void> {
    const { view, brokerId, loadId } = target;
    if (target.mode !== 'opt_out' || target.loadError || target.autoFilledLoadId === loadId) return;
    target.autoFilledLoadId = loadId;
    const wasDone = queue?.done;
    const page = view.webContents;
    const isCurrent = () => guided === target && target.loadId === loadId && !target.loadError && !page.isDestroyed();

    await wait(FORM_MOUNT_MS);
    if (!isCurrent()) return;
    const { autoFillOnGuidedLoad, strictDomainMatch } = service.getSafetySettings();
    const profile = service.getProfile();
    if (!autoFillOnGuidedLoad || !profile.isConfigured) return;
    if (!mayAutoFill(service.getBrokerDetail(brokerId).broker.domain, page.getURL(), strictDomainMatch)) return;
    const result = await fillPage(target, profile);
    // The end of the queue is the more important news.
    if (result.filledCount && isCurrent() && queue?.done === wasDone) {
      target.window.webContents.send(GUIDED_CHANNELS.notice, filledNotice('Auto-filled', result, profile));
    }
  }

  // -------------------------------------------------------------- Toolbar actions

  async function autoFill(target: Guided): Promise<GuidedNotice> {
    if (protocolOf(target.view.webContents.getURL()) !== 'https:') {
      return { tone: 'error', text: 'This page is not secure, so nothing was filled in' };
    }
    const profile = service.getProfile();
    if (!profile.isConfigured) return { tone: 'error', text: 'Add your details to your profile first' };
    const result = await fillPage(target, profile);
    if (!result.filledCount) return { tone: 'info', text: 'No empty basic fields found on this page' };
    return filledNotice('Filled', result, profile);
  }

  /** Changes the address for this broker and, if the page on screen is one that may be filled in, in its form as well. */
  async function selectEmail(target: Guided, email: unknown): Promise<GuidedNotice> {
    const profile = service.getProfile();
    const selected = submittableEmails(profile.emails).find((candidate) => candidate === email);
    if (!selected) throw new Error('That email is not in your profile');
    target.activeEmail = selected;
    sendState();

    const page = target.view.webContents;
    const text = `Selected ${selected}`;
    // There is no form yet, and filling it in on load takes the address that is active by then.
    if (page.isLoadingMainFrame()) return { tone: 'info', text };
    const { domain } = service.getBrokerDetail(target.brokerId).broker;
    if (target.loadError || !mayAutoFill(domain, page.getURL(), service.getSafetySettings().strictDomainMatch)) {
      return { tone: 'info', text: `${text} — this page was not filled in`, detail: 'It is not a trusted page of this broker' };
    }
    const { filledCount } = await fillPage(target, profile, { replaceEmail: true });
    if (!filledCount) return { tone: 'info', text: `${text} — no email field on this page` };
    const updated = `${text} — updated ${filledCount} email field${filledCount === 1 ? '' : 's'}`;
    return profile.isDemo ? { tone: 'info', text: `Demo data, do not submit: ${updated}` } : { tone: 'success', text: updated };
  }

  /** Leaves the form alone, because the user may still be on their way out of it. */
  function logEmailSubmitted(target: Guided): GuidedNotice {
    const email = activeEmailOf(target);
    if (!email) return { tone: 'error', text: 'Add an email address to your profile first' };
    const { submittedEmails } = service.recordEmailSubmission(target.brokerId, { email, method: 'guided_form' });
    const emails = submittableEmails(service.getProfile().emails);
    const next = nextUnsubmittedEmail(emails, submittedEmails);
    if (next) target.activeEmail = next;
    onRecorded();
    if (next) return { tone: 'success', text: `Logged ${email} · Next: ${next}` };
    return { tone: 'success', text: emails.length > 1 ? `Logged ${email} · All ${emails.length} emails submitted` : `Logged ${email}` };
  }

  async function run(target: Guided, action: GuidedAction): Promise<GuidedNotice | null> {
    const { view, brokerId, requestedUrl, loadError } = target;
    const page = view.webContents;
    switch (action.type) {
      case 'back':
        page.navigationHistory.goBack();
        return null;
      case 'forward':
        page.navigationHistory.goForward();
        return null;
      case 'reload':
        if (loadError || !page.getURL()) load(page, requestedUrl);
        else page.reload();
        return null;
      case 'open_external':
        await shell.openExternal(requireHttps(currentUrl(target)));
        return { tone: 'info', text: 'Opened in your default browser' };
      case 'copy_letter':
        clipboard.writeText(service.getBrokerDetail(brokerId).optOutLetter);
        return { tone: 'success', text: 'Copied! Paste it into the form or an email' };
      case 'copy_email': {
        const { privacyEmail } = service.getBrokerDetail(brokerId).broker;
        if (!privacyEmail) throw new Error('No privacy email is on record');
        clipboard.writeText(privacyEmail);
        return { tone: 'success', text: `Copied ${privacyEmail}` };
      }
      case 'open_page': {
        if (!GUIDED_MODES.includes(action.page)) throw new Error('Unknown page');
        const url = requireHttps(pagesOf(target)[action.page]);
        target.mode = action.page;
        goTo(target, url);
        sendState();
        return null;
      }
      case 'queue_prev':
      case 'queue_next': {
        const direction = action.type === 'queue_next' ? 1 : -1;
        if (queue && step(queue, direction)) return null;
        return { tone: 'info', text: `No ${direction > 0 ? 'next' : 'previous'} broker in the queue` };
      }
      case 'open_url':
        goTo(target, requireHttps(action.url));
        return null;
      case 'auto_fill':
        return autoFill(target);
      case 'select_email':
        return selectEmail(target, action.email);
      case 'log_email_submitted':
        return logEmailSubmitted(target);
      case 'verdict': {
        if (!GUIDED_VERDICTS.includes(action.verdict)) throw new Error('Unknown verdict');
        const { note, saved, notice } = VERDICTS[action.verdict];
        const evidence = action.verdict === 'defunct' ? parkedWarningOf(target) : undefined;
        const { matchedFields, matchedPreview } = action;
        const email = action.verdict === 'in_progress' ? activeEmailOf(target) : undefined;
        const { name } = service.recordManualCheck(brokerId, {
          verdict: action.verdict,
          note: evidence ?? note,
          ...(action.verdict === 'exposed' && { matchedFields, matchedPreview }),
          email,
        });
        const isDone = queue?.done;
        if (isAdvancing(action.verdict)) queue?.completed.add(brokerId);
        onRecorded();
        if (!queue || isDone || !isAdvancing(action.verdict)) {
          return { tone: 'success', text: notice(name), ...(email && { detail: `Submitted ${email}` }) };
        }
        return advance(queue, `Saved ${saved} for ${name}`);
      }
    }
  }

  /** The guided window whose toolbar sent the message. Anything else has no business on these channels. */
  function guidedFor({ sender }: Electron.IpcMainInvokeEvent): Guided {
    if (!guided || sender !== guided.window.webContents) throw new Error('Not available here');
    return guided;
  }

  ipcMain.handle(GUIDED_CHANNELS.getState, (event) => stateOf(guidedFor(event)));
  ipcMain.handle(GUIDED_CHANNELS.run, async (event, brokerId: unknown, action: GuidedAction): Promise<GuidedNotice | null> => {
    const target = guidedFor(event);
    if (brokerId !== target.brokerId) return { tone: 'error', text: 'The broker changed. Try again.' };
    try {
      return await run(target, action);
    } catch (error) {
      return { tone: 'error', text: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle(GUIDED_CHANNELS.copyUrl, async (event): Promise<{ copied: boolean }> => {
    const url = currentUrl(guidedFor(event));
    try {
      await clipboard.writeText(url);
      return { copied: true };
    } catch {
      return { copied: false };
    }
  });

  ipcMain.handle(GUIDED_CHANNELS.setToolbarHeight, (event, px: unknown): void => {
    const target = guidedFor(event);
    if (typeof px !== 'number' || !Number.isFinite(px)) throw new Error('The height must be a number');
    target.toolbarHeight = Math.round(px);
    layout(target);
  });

  const close = () => guided?.window.close();

  return {
    open,
    close,
    refresh: sendState,
    async clearData() {
      close();
      await pageSession.clearStorageData();
      await pageSession.clearCache();
    },
  };
}
