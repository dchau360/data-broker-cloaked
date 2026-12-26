import { useMemo } from 'react';
import type { ExposedDetails } from '../../shared/exposed-details';
import type { GuidedVerdict } from '../../shared/guided';
import type {
  BulkRemovalInput,
  DataBroker,
  EmailDraftInput,
  EmailSendInput,
  OptOutCheckInput,
  PageMonitorResult,
  RegistrySyncInput,
  ReportFormat,
  RequestRemovalInput,
  VerificationInput,
} from '../../shared/types';
import { api } from '../lib/api';
import { LINK_STYLES, STATUS_STYLES, plural } from '../lib/format';
import { type Toast, useApp } from './AppContext';

/** Keys for `isBusy`. */
export const BUSY = {
  bulk: 'bulk-remove',
  simulate: 'simulate-responses',
  export: 'export-report',
  workspace: 'replace-workspace',
  registry: 'sync-registry',
  guided: 'open-guided',
  /** For a batch, or for one broker. */
  links: (id = 'batch') => `check-links:${id}`,
  pages: (id = 'batch') => `check-pages:${id}`,
  acknowledge: (id: string) => `acknowledge-page:${id}`,
  broker: (id: string) => `broker:${id}`,
};

const VERDICT_NOTES: Record<GuidedVerdict, string> = {
  exposed: 'You can request a removal now.',
  clear: 'It no longer needs a check.',
  in_progress: 'The removal is in progress.',
  skipped: 'You shared nothing. You can still request a removal later.',
  defunct: 'Scans and bulk removals leave it out from now on.',
};

const PAGE_OUTCOMES: Record<PageMonitorResult['outcome'], Omit<Toast, 'id'>> = {
  baseline: { tone: 'success', title: 'Page recorded', description: 'The next check will be compared with this one.' },
  unchanged: { tone: 'success', title: 'Page unchanged', description: 'It looks the same as last time.' },
  changed: { tone: 'warning', title: 'Page changed' },
  bot_blocked: { tone: 'info', title: 'Bot check in the way', description: 'The page could not be compared. Look at it in a browser.' },
  unavailable: { tone: 'warning', title: 'Page not available', description: 'It could not be compared. Try again later.' },
};

/** `12 OK · 3 broken`, without the zeros. */
const tally = (...counts: [count: number, label: string][]): string =>
  counts
    .filter(([count]) => count > 0)
    .map(([count, label]) => `${count.toLocaleString('en-US')} ${label}`)
    .join(' · ');

/** Actions offered in several places, each with its busy state and toast. */
export function useActions() {
  const { runAction, pushToast, navigate } = useApp();
  return useMemo(
    () => ({
      /** A `sensitive` broker needs `confirmSensitiveSharing`, given in its inspector. */
      requestRemoval: (broker: DataBroker, input?: RequestRemovalInput) =>
        runAction(BUSY.broker(broker.id), async () => {
          const updated = await api.requestRemoval(broker.id, input);
          pushToast({
            tone: 'success',
            title: `Removal requested from ${updated.name}`,
            description: `Usually takes about ${plural(updated.avgRemovalDays, 'day')}.`,
          });
          return updated;
        }),

      skipBroker: (broker: DataBroker) =>
        runAction(BUSY.broker(broker.id), async () => {
          const updated = await api.skipBroker(broker.id);
          pushToast({
            tone: 'info',
            title: `${updated.name} skipped`,
            description: 'You shared nothing. You can still request a removal later.',
          });
          return updated;
        }),

      /** Requests removals from basic brokers only, and reports how many others were held back. */
      bulkRemove: (input?: BulkRemovalInput) =>
        runAction(BUSY.bulk, async () => {
          const result = await api.bulkRemoveExposed(input);
          const heldBack = result.skippedSensitive.length;
          const heldBackNote =
            heldBack > 0 &&
            `${plural(heldBack, 'broker')} requiring private info ${heldBack === 1 ? 'was' : 'were'} held back for your review`;
          pushToast(
            result.submittedCount
              ? {
                  tone: 'success',
                  title: `Submitted ${plural(result.submittedCount, 'basic removal')}`,
                  description: heldBackNote ? `${heldBackNote}.` : 'Track them under In Progress.',
                }
              : {
                  tone: 'info',
                  title: 'No basic listings to remove',
                  description: heldBackNote ? `${heldBackNote}.` : 'No listing is exposed right now.',
                },
          );
          return result;
        }),

      openUrl: (url: string) => runAction('open-url', () => api.openExternalUrl(url)),

      /** Opens the broker's opt-out page in the app's own browser window; `lookupUrl` replaces the search page it offers. */
      openGuided: (broker: DataBroker, lookupUrl?: string) =>
        runAction(BUSY.guided, () => api.openGuidedBrowser({ brokerId: broker.id, mode: 'opt_out', lookupUrl })),

      /** Steps through the opt-out pages of several brokers in the guided browser. See `buildBasicOptOutQueue`. */
      startQueue: (brokers: DataBroker[]) =>
        runAction(BUSY.guided, async () => {
          const queueBrokerIds = brokers.map(({ id }) => id);
          const [brokerId] = queueBrokerIds;
          return brokerId && api.openGuidedBrowser({ brokerId, mode: 'opt_out', queueBrokerIds });
        }),

      /** Records what the user found when they looked at the site, and what they ticked if it was their data. */
      recordVerdict: (broker: DataBroker, verdict: GuidedVerdict, details?: ExposedDetails) =>
        runAction(BUSY.broker(broker.id), async () => {
          const updated = await api.recordManualCheck(broker.id, { verdict, ...details });
          pushToast({
            tone: verdict === 'exposed' ? 'warning' : verdict === 'skipped' || verdict === 'defunct' ? 'info' : 'success',
            title: `${updated.name}: ${STATUS_STYLES[updated.status].label}`,
            description: VERDICT_NOTES[verdict],
          });
          return updated;
        }),

      /** Records an address that the user submitted in some way of their own. */
      markEmailSubmitted: (broker: DataBroker, email: string) =>
        runAction(BUSY.broker(broker.id), async () => {
          const updated = await api.recordEmailSubmission(broker.id, { email, method: 'manual' });
          pushToast({ tone: 'success', title: `${email} marked as sent`, description: `Submitted to ${updated.name}.` });
          return updated;
        }),

      unmarkEmailSubmitted: (broker: DataBroker, email: string) =>
        runAction(BUSY.broker(broker.id), async () => {
          const updated = await api.removeEmailSubmission(broker.id, email);
          pushToast({ tone: 'info', title: `${email} unmarked`, description: `No longer counts as submitted to ${updated.name}.` });
          return updated;
        }),

      /** Changes what a listing on record shows. A removal request under way goes on. */
      updateExposedDetails: (broker: DataBroker, details: ExposedDetails) =>
        runAction(BUSY.broker(broker.id), async () => {
          const updated = await api.recordManualCheck(broker.id, { verdict: 'exposed', keepStatus: true, ...details });
          pushToast({ tone: 'success', title: `${updated.name}: exposed details saved` });
          return updated;
        }),

      /** Opens a draft and leaves the sending to the user, so nothing is recorded yet. */
      openMailDraft: (broker: DataBroker, to: string, input?: EmailDraftInput) =>
        runAction(BUSY.broker(broker.id), () => api.openMailtoOptOut(broker.id, to, input)),

      markMailSent: (broker: DataBroker, to: string) =>
        runAction(BUSY.broker(broker.id), async () => {
          const updated = await api.markEmailOptOutSent(broker.id, to, 'mailto');
          pushToast({ tone: 'success', title: `Opt-out to ${updated.name} recorded`, description: `Emailed to ${to}.` });
          return updated;
        }),

      /** Emails the letter through the user's mail server. A `sensitive` broker needs their consent. */
      sendOptOutEmail: (broker: DataBroker, to: string, input: EmailSendInput) =>
        runAction(BUSY.broker(broker.id), async () => {
          const result = await api.sendEmailOptOutSmtp(broker.id, to, input);
          pushToast({
            tone: 'success',
            title: `Opt-out email sent to ${result.broker.name}`,
            description: `To ${to}. Message ID: ${result.messageId}`,
          });
          return result;
        }),

      /** Erases everything, which brings up the setup screen. */
      startFresh: () =>
        runAction(BUSY.workspace, async () => {
          const profile = await api.resetToFresh();
          navigate('dashboard');
          pushToast({ tone: 'success', title: 'Workspace cleared', description: 'Add your own info to begin.' });
          return profile;
        }),

      loadDemo: () =>
        runAction(BUSY.workspace, async () => {
          const overview = await api.loadDemoData();
          navigate('dashboard');
          pushToast({ tone: 'info', title: 'Sample data loaded', description: 'Alex Mercer is a fictional person.' });
          return overview;
        }),

      simulateResponses: () =>
        runAction(BUSY.simulate, async () => {
          const result = await api.simulateBrokerResponses();
          pushToast({
            tone: result.actionRequired.length ? 'warning' : result.processedCount ? 'success' : 'info',
            title: result.processedCount ? 'Broker responses simulated' : 'No responses to simulate',
            description: result.summary,
          });
          return result;
        }),

      /** Downloads the broker registry and says what a sync would change, without saving anything. */
      previewRegistry: () => runAction(BUSY.registry, () => api.previewRegistrySync()),

      /** Imports the broker registry from GitHub, or from the bundled copy when that fails. */
      syncRegistry: (input?: RegistrySyncInput) =>
        runAction(BUSY.registry, async () => {
          const result = await api.syncBrokerRegistry(input);
          pushToast({
            tone: result.usedFallback ? 'warning' : 'success',
            title: result.usedFallback ? 'Broker registry imported from the offline copy' : 'Broker registry synced',
            description: result.summary,
          });
          return result;
        }),

      /** Opens the opt-out links of several brokers to see whether they work and where they lead. */
      checkLinks: (input: OptOutCheckInput) =>
        runAction(BUSY.links(), async () => {
          const result = await api.checkOptOutLinks(input);
          const { untrustedRedirectCount: untrusted, autoDefunctCount: defunct, brokenCount, redirectCount, remainingCount } = result;
          const counts = tally(
            [result.okCount, 'OK'],
            [brokenCount, 'broken'],
            [untrusted, 'redirect warning'],
            [redirectCount - untrusted, 'redirected'],
            [result.botBlockedCount, 'bot blocked'],
            [result.unreachableCount, 'unreachable'],
          );
          pushToast({
            tone: untrusted || (brokenCount && !defunct) ? 'warning' : result.checkedCount ? 'success' : 'info',
            title: defunct
              ? `${plural(defunct, 'dead or for-sale broker')} moved to Defunct`
              : untrusted
                ? `${plural(untrusted, 'opt-out link')} ${untrusted === 1 ? 'leads' : 'lead'} to an untrusted site`
                : `Checked ${plural(result.checkedCount, 'opt-out link')}`,
            description: [
              defunct ? `Checked ${plural(result.checkedCount, 'link')}: ${counts}.` : counts && `${counts}.`,
              remainingCount > 0 && `${remainingCount.toLocaleString('en-US')} not checked this time: run again to continue.`,
            ]
              .filter(Boolean)
              .join(' '),
          });
          return result;
        }),

      checkLink: (broker: DataBroker) =>
        runAction(BUSY.links(broker.id), async () => {
          const result = await api.checkOptOutLinks({ brokerIds: [broker.id] });
          const link = result.results[0];
          if (!link) return result;
          if (result.autoDefunctCount) {
            pushToast({
              tone: 'info',
              title: `${broker.name} moved to Defunct`,
              description: `${link.defunctReason}. ${VERDICT_NOTES.defunct}`,
            });
            return result;
          }
          const { label, hint } = LINK_STYLES[link.linkStatus];
          pushToast({
            tone: link.linkRedirectWarning || link.linkStatus === 'broken' ? 'warning' : link.linkStatus === 'ok' ? 'success' : 'info',
            title: `${broker.name} opt-out link: ${link.linkRedirectWarning ? 'Redirect Warning' : label}`,
            description: link.linkRedirectWarning ?? hint,
          });
          return result;
        }),

      /** Compares the opt-out pages of several brokers with how they looked last time. */
      checkPages: (input: OptOutCheckInput) =>
        runAction(BUSY.pages(), async () => {
          const result = await api.checkOptOutPageChanges(input);
          pushToast({
            tone: result.changedCount ? 'warning' : result.checkedCount ? 'success' : 'info',
            title: result.changedCount
              ? `${plural(result.changedCount, 'opt-out page')} changed`
              : `Looked at ${plural(result.checkedCount, 'opt-out page')}`,
            description: tally(
              [result.unchangedCount, 'unchanged'],
              [result.baselineCount, 'recorded for the first time'],
              [result.botBlockedCount, 'bot blocked'],
              [result.unavailableCount, 'not available'],
              [result.remainingCount, 'remaining'],
            ),
          });
          return result;
        }),

      checkPage: (broker: DataBroker) =>
        runAction(BUSY.pages(broker.id), async () => {
          const result = await api.checkOptOutPageChanges({ brokerIds: [broker.id] });
          const page = result.results[0];
          if (!page) return result;
          const { tone, title, description } = PAGE_OUTCOMES[page.outcome];
          pushToast({ tone, title: `${broker.name}: ${title}`, description: page.changes.join('. ') || description });
          return result;
        }),

      acknowledgePageChange: (broker: DataBroker) =>
        runAction(BUSY.acknowledge(broker.id), async () => {
          const updated = await api.acknowledgePageChange(broker.id);
          pushToast({ tone: 'success', title: `${updated.name} page change reviewed`, description: 'The alert is cleared.' });
          return updated;
        }),

      rescan: (broker: DataBroker) =>
        runAction(BUSY.broker(broker.id), async () => {
          const result = await api.rescanBroker(broker.id);
          const isWorse = result.statusChanged && !['removed', 'clear'].includes(result.broker.status);
          pushToast({
            tone: isWorse ? 'warning' : result.statusChanged ? 'success' : 'info',
            title: result.message,
            description: result.statusChanged
              ? `${STATUS_STYLES[result.previousStatus].label} → ${STATUS_STYLES[result.broker.status].label}`
              : undefined,
          });
          return result;
        }),

      completeVerification: (broker: DataBroker, input: VerificationInput) =>
        runAction(BUSY.broker(broker.id), async () => {
          const updated = await api.completeVerification(broker.id, input);
          pushToast({
            tone: 'success',
            title: `${updated.name} verification completed`,
            description: 'The removal is now in progress.',
          });
          return updated;
        }),

      exportReport: (format: ReportFormat = 'html') =>
        runAction(BUSY.export, async () => {
          const result = await api.exportReportToFile(format);
          pushToast(
            result.saved
              ? { tone: 'success', title: 'Report saved', description: result.filePath }
              : { tone: 'info', title: 'Export cancelled', description: 'No file was written.' },
          );
          return result;
        }),
    }),
    [runAction, pushToast, navigate],
  );
}
