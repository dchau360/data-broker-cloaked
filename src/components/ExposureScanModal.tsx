import { CircleAlert, CircleCheck, Globe, Info, LoaderCircle, Lock, Radar, ScanEye, Zap } from 'lucide-react';
import type { DataBroker, LiveCheckOutcome, ScanResult } from '../../shared/types';
import { type ScanState, useApp } from '../context/AppContext';
import { BUSY, useActions } from '../context/useActions';
import { cx } from '../lib/cx';
import { OUTCOME_STYLES, STATUS_STYLES, TIER_STYLES, formatDate, plural } from '../lib/format';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';

/** The ways an automatic check can end. */
type ScanOutcome = Exclude<LiveCheckOutcome, 'user_verified'>;
type OutcomeCounts = Partial<Record<LiveCheckOutcome, number>>;

const TILES: { outcome: ScanOutcome; label: string; tone: string }[] = [
  { outcome: 'exposed', label: 'Matched Live', tone: 'text-danger' },
  { outcome: 'clear', label: 'Verified Clear', tone: 'text-protected' },
  { outcome: 'blocked_bot_check', label: 'Bot/CAPTCHA Protected', tone: 'text-warn' },
  { outcome: 'no_public_search', label: 'No Public Search', tone: 'text-ink' },
  { outcome: 'unreachable', label: 'Unreachable', tone: 'text-warn' },
];

function OutcomeTiles({ counts }: { counts: OutcomeCounts }) {
  return (
    <dl className="grid grid-cols-5 gap-2">
      {TILES.map(({ outcome, label, tone }) => {
        const count = counts[outcome] ?? 0;
        return (
          <div key={outcome} className="flex flex-col-reverse justify-end rounded-lg bg-app/50 px-2.5 py-2.5 ring-1 ring-line ring-inset">
            <dt className="mt-0.5 text-[11px] leading-snug text-faint">{label}</dt>
            <dd className={cx('text-xl font-semibold tabular-nums', count ? tone : 'text-faint')}>{count}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Follows the scan broker by broker. */
function ScanProgress() {
  const { scanProgress } = useApp();
  const { completed = 0, total = 0, counts = {}, recent = [] } = scanProgress ?? {};
  const [latest] = recent;
  const percent = total ? Math.round((completed / total) * 100) : 0;
  // Saving the results takes a moment after the last site.
  const isSaving = total > 0 && completed === total;

  return (
    <div className="space-y-5 p-5">
      <div>
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <p className="flex min-w-0 items-center gap-2 text-[13px] font-medium">
            <LoaderCircle className="size-4 shrink-0 animate-spin text-accent-soft" aria-hidden />
            <span className="truncate">
              {isSaving ? 'Saving the results…' : latest ? `Checking live sites… ${latest.brokerName}` : 'Contacting the first sites…'}
            </span>
          </p>
          <span className="shrink-0 text-xs text-muted tabular-nums">{total > 0 && `${completed} / ${total}`}</span>
        </div>
        <div
          role="progressbar"
          aria-label="Exposure scan"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="h-1.5 overflow-hidden rounded-full bg-white/8"
        >
          <div className="h-full rounded-full bg-accent transition-[width]" style={{ width: `${percent}%` }} />
        </div>
      </div>
      <OutcomeTiles counts={counts} />
      <ul className="min-h-41 space-y-1" aria-label="Latest results">
        {recent.map(({ completed: position, brokerName, outcome }) => (
          <li key={position} className="flex h-8 items-center justify-between gap-3 rounded-lg px-2.5">
            <span className="truncate">{brokerName}</span>
            <span className={cx('shrink-0 text-xs', OUTCOME_STYLES[outcome].text)}>{OUTCOME_STYLES[outcome].label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BrokerChip({ broker, onSelect }: { broker: DataBroker; onSelect(): void }) {
  return (
    <button
      type="button"
      title={`${TIER_STYLES[broker.removalTier].label}. Open its details.`}
      onClick={onSelect}
      className="flex h-7 items-center gap-2 rounded-full bg-danger/10 px-3 text-xs font-medium ring-1 ring-danger/30 transition-colors ring-inset hover:bg-danger/20"
    >
      <span className="size-1.5 rounded-full bg-danger" />
      {broker.name}
      {broker.removalTier === 'sensitive' && <Lock className="size-3 text-warn" aria-label="Requires private info" />}
    </button>
  );
}

function ScanSummary({ result }: { result: ScanResult }) {
  const { overview, navigate, inspectBroker, closeScanModal, startScan, isBusy } = useApp();
  const { bulkRemove } = useActions();
  // Live rather than from the result, so that the buttons follow what happens after the scan.
  const openCount = overview
    ? overview.brokersByStatus.exposed + overview.brokersByStatus.relisted
    : result.openExposureCount;
  const basicCount = overview?.basicOpenCount ?? 0;
  const privateCount = openCount - basicCount;
  const needsCheckCount = overview?.brokersByStatus.manual_check ?? 0;

  const { verifiedClearCount, blockedByBotCheckCount, noPublicSearchCount, unreachableCount, autoDefunctCount } = result;
  const uncheckedCount = blockedByBotCheckCount + noPublicSearchCount + unreachableCount;
  // Includes listings that were already known, which `newExposures` leaves out.
  const matchedCount = result.brokersScanned - verifiedClearCount - uncheckedCount;
  // Nobody has to look at a site that is known to be gone.
  const needsLookCount = uncheckedCount - autoDefunctCount;
  const counts: OutcomeCounts = {
    exposed: matchedCount,
    clear: verifiedClearCount,
    blocked_bot_check: blockedByBotCheckCount,
    no_public_search: noPublicSearchCount,
    unreachable: unreachableCount,
  };

  const reviewNeedsCheck = () => {
    closeScanModal();
    navigate('brokers', { brokers: { statuses: ['manual_check'] } });
  };
  const reviewPrivate = () => {
    closeScanModal();
    navigate('brokers', { brokers: { statuses: ['exposed', 'relisted'], removalTier: 'sensitive' } });
  };

  return (
    <>
      <div className="space-y-5 overflow-y-auto p-5">
        <div className="flex items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-protected/12 text-protected">
            <CircleCheck className="size-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Scan complete: {plural(result.brokersScanned, 'broker')}</p>
            <p className="text-xs text-faint">
              {result.nextScheduledScanAt
                ? `Next automatic check on ${formatDate(result.nextScheduledScanAt)}`
                : 'Automatic checks are off'}
            </p>
          </div>
          <Button size="sm" variant="ghost" icon={Radar} onClick={startScan}>
            Scan again
          </Button>
        </div>

        <OutcomeTiles counts={counts} />

        {autoDefunctCount > 0 && (
          <p className="inline-flex items-center gap-2 rounded-full bg-white/5 px-3 py-1.5 text-xs font-medium text-muted ring-1 ring-line-strong ring-inset">
            <Globe className="size-3.5 shrink-0 text-faint" aria-hidden />
            {autoDefunctCount} auto-marked defunct (parked/dead)
          </p>
        )}

        {needsLookCount > 0 && (
          <p className="flex items-start gap-2 rounded-lg bg-accent/8 px-3 py-2.5 text-xs leading-relaxed text-muted ring-1 ring-accent/25 ring-inset">
            <Info className="mt-0.5 size-3.5 shrink-0 text-accent-soft" aria-hidden />
            <span>
              <span className="font-semibold text-ink">
                {plural(needsLookCount, 'site')} could not be checked automatically
              </span>{' '}
              because of Cloudflare or a CAPTCHA, no search we can run, or no response. We never bypass those checks or
              guess: such a site is marked{' '}
              <span className="font-semibold text-accent-soft">{STATUS_STYLES.manual_check.label}</span> for you to look
              at, unless an earlier result still stands.
            </span>
          </p>
        )}

        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <h3 className="text-xs font-medium text-muted">Newly discovered</h3>
            {privateCount > 0 && (
              <button type="button" onClick={reviewPrivate} className="flex items-center gap-1 text-xs text-warn hover:underline">
                <Lock className="size-3" aria-hidden />
                Review {privateCount} requiring private info
              </button>
            )}
          </div>
          {result.newExposures.length ? (
            <div className="flex flex-wrap gap-1.5">
              {result.newExposures.map((broker) => (
                <BrokerChip
                  key={broker.id}
                  broker={broker}
                  onSelect={() => {
                    closeScanModal();
                    inspectBroker(broker.id);
                  }}
                />
              ))}
            </div>
          ) : (
            <p className="text-xs text-faint">No new listing was found on the sites that could be searched.</p>
          )}
        </div>
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3.5">
        <Button variant="ghost" onClick={closeScanModal}>
          Done
        </Button>
        {needsCheckCount > 0 && (
          <Button variant={basicCount > 0 ? 'secondary' : 'primary'} icon={ScanEye} onClick={reviewNeedsCheck}>
            Review Needs Check ({needsCheckCount})
          </Button>
        )}
        {basicCount > 0 && (
          <Button variant="primary" icon={Zap} busy={isBusy(BUSY.bulk)} onClick={() => void bulkRemove()}>
            Remove Basic Exposed ({basicCount})
          </Button>
        )}
      </footer>
    </>
  );
}

function ScanBody({ scan }: { scan: Exclude<ScanState, { phase: 'idle' }> }) {
  const { startScan } = useApp();

  if (scan.phase === 'error') {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 p-10 text-center">
        <CircleAlert className="size-7 text-danger" aria-hidden />
        <p className="text-sm font-semibold">The scan did not finish</p>
        <p className="text-xs text-faint select-text">{scan.message}</p>
        <Button onClick={startScan}>Try again</Button>
      </div>
    );
  }
  if (scan.phase === 'done') return <ScanSummary result={scan.result} />;
  return <ScanProgress />;
}

export function ExposureScanModal() {
  const { scan, isScanModalOpen, closeScanModal } = useApp();
  return (
    <Modal
      open={isScanModalOpen}
      onClose={closeScanModal}
      title="Exposure scan"
      description="Searches the live broker sites, which see the detail being looked up."
      className="max-w-[620px]"
    >
      {scan.phase !== 'idle' && <ScanBody key={scan.runId} scan={scan} />}
    </Modal>
  );
}
