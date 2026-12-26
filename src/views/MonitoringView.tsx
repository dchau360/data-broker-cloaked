import { CalendarClock, Landmark, RefreshCw, ShieldCheck, ShieldOff, X } from 'lucide-react';
import { useState } from 'react';
import { CA_DROP_URL } from '../../shared/registry';
import type { DataBroker, MonitoringSettings, RescanResult } from '../../shared/types';
import { MonitoringSettingsCard } from '../components/settings/MonitoringSettingsCard';
import { Badge, BrokerStatusBadge } from '../components/ui/Badges';
import { Button, IconButton } from '../components/ui/Button';
import { Card, CardHeader, EmptyState, LoadState } from '../components/ui/Card';
import { Monogram } from '../components/ui/Monogram';
import { TimeAgo } from '../components/ui/TimeAgo';
import { View } from '../components/ui/View';
import { useApp, useLiveQuery } from '../context/AppContext';
import { BUSY, useActions } from '../context/useActions';
import { api } from '../lib/api';
import { cx } from '../lib/cx';
import { FREQUENCY_LABELS, formatDate, plural } from '../lib/format';

const RESCAN_KEY = 'rescan-check';

function RescanBanner({ result, onDismiss }: { result: RescanResult; onDismiss(): void }) {
  const { inspectBroker } = useApp();
  const stats = [
    { label: 'Checked', value: result.brokersChecked },
    { label: 'Still removed', value: result.stillRemovedCount },
    { label: 'Need a manual check', value: result.unverifiedCount },
    { label: 'Newly re-listed', value: result.relisted.length },
    { label: 'Auto-resubmitted', value: result.autoSubmittedCount },
  ];
  const hasRelisted = result.relisted.length > 0;
  return (
    <div
      role="status"
      className={cx(
        'mt-5 rounded-xl p-4 ring-1 ring-inset',
        hasRelisted ? 'bg-danger/8 ring-danger/25' : 'bg-protected/8 ring-protected/25',
      )}
    >
      <div className="flex items-start justify-between">
        <p className="font-semibold">
          {hasRelisted
            ? `${plural(result.relisted.length, 'broker')} listed you again`
            : result.unverifiedCount
              ? 'No listing was seen again, but some need a manual check'
              : 'Every removed listing is still gone'}
        </p>
        <IconButton icon={X} label="Dismiss result" onClick={onDismiss} className="-mt-1.5 -mr-1.5" />
      </div>
      <dl className="mt-2 flex flex-wrap gap-x-8 gap-y-2">
        {stats.map(({ label, value }) => (
          <div key={label} className="flex items-baseline gap-1.5">
            <dd className="text-lg font-semibold tabular-nums">{value}</dd>
            <dt className="text-xs text-muted">{label}</dt>
          </div>
        ))}
      </dl>
      {hasRelisted && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {result.relisted.map((broker) => (
            <Button key={broker.id} size="sm" onClick={() => inspectBroker(broker.id)}>
              {broker.name}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function HeroCard({ settings }: { settings: MonitoringSettings }) {
  const { isBusy, runAction } = useApp();
  const [result, setResult] = useState<RescanResult>();
  const run = async () => {
    const next = await runAction(RESCAN_KEY, () => api.runRescanCheck());
    if (next) setResult(next);
  };

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-semibold">Keep removed listings gone</h2>
            <Badge
              className={
                settings.autoRescanEnabled
                  ? 'bg-protected/10 text-protected ring-protected/25'
                  : 'bg-white/5 text-muted ring-white/10'
              }
            >
              <span className={cx('size-1.5 rounded-full', settings.autoRescanEnabled ? 'bg-protected' : 'bg-faint')} />
              Auto-rescan {settings.autoRescanEnabled ? 'on' : 'off'}
            </Badge>
          </div>
          <p className="mt-1.5 leading-relaxed text-muted">
            Brokers often rebuild profiles from new records. A re-scan checks every removed listing and flags the ones
            that came back. The sites see the detail being looked up, and some can only be checked by you.
          </p>
        </div>
        <Button variant="primary" icon={RefreshCw} busy={isBusy(RESCAN_KEY)} onClick={() => void run()}>
          Run Re-scan Check Now
        </Button>
      </div>
      <dl className="mt-5 grid grid-cols-3 gap-4 border-t border-line pt-4">
        <div>
          <dt className="text-xs text-faint">Last full scan</dt>
          <dd className="mt-0.5 font-medium">
            {settings.lastFullScanAt ? <TimeAgo iso={settings.lastFullScanAt} /> : 'Never'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-faint">Next scheduled scan</dt>
          <dd className="mt-0.5 font-medium tabular-nums">{formatDate(settings.nextScheduledScanAt, 'Not scheduled')}</dd>
        </div>
        <div>
          <dt className="text-xs text-faint">Frequency</dt>
          <dd className="mt-0.5 font-medium">{FREQUENCY_LABELS[settings.frequency]}</dd>
        </div>
      </dl>
      {result && <RescanBanner result={result} onDismiss={() => setResult(undefined)} />}
    </Card>
  );
}

function ReappearanceRow({ broker }: { broker: DataBroker }) {
  const { inspectBroker, isBusy } = useApp();
  const { requestRemoval } = useActions();
  const canRemove = broker.status === 'relisted' || broker.status === 'exposed';
  return (
    <li className="flex items-center gap-3 border-t border-line py-2.5 first:border-t-0 first:pt-0 last:pb-0">
      <Monogram name={broker.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{broker.name}</p>
        <p className="truncate text-xs text-faint tabular-nums">
          Reappeared {plural(broker.reappearanceCount, 'time')} · {broker.domain}
        </p>
      </div>
      <BrokerStatusBadge status={broker.status} />
      <div className="flex gap-1.5">
        {canRemove && (
          <Button
            size="sm"
            variant="primary"
            icon={ShieldOff}
            busy={isBusy(BUSY.broker(broker.id))}
            onClick={() => void requestRemoval(broker)}
          >
            Request Removal
          </Button>
        )}
        <Button size="sm" onClick={() => inspectBroker(broker.id)}>
          Inspect
        </Button>
      </div>
    </li>
  );
}

const SCHEDULE_PREVIEW = 6;
type Urgency = 'overdue' | 'dueSoon' | 'upcoming';
const URGENCY: Record<Urgency, { label: string; tone: string; badge: string }> = {
  overdue: { label: 'Overdue', tone: 'text-danger', badge: 'bg-danger/10 text-danger ring-danger/30' },
  dueSoon: { label: 'Due in 14 Days', tone: 'text-warn', badge: 'bg-warn/10 text-warn ring-warn/25' },
  upcoming: { label: 'Upcoming', tone: 'text-ink', badge: 'bg-white/5 text-muted ring-white/10' },
};

function ScheduleRow({ broker, urgency }: { broker: DataBroker; urgency: Urgency }) {
  const { inspectBroker, isBusy } = useApp();
  const { rescan } = useActions();
  const { nextRecheckDueAt, readdDays, lastScannedAt } = broker;
  return (
    <li className="flex items-center gap-3 border-t border-line py-2.5 last:pb-0">
      <Monogram name={broker.name} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{broker.name}</p>
        <p className="truncate text-xs text-faint tabular-nums">
          Re-lists every ~{plural(readdDays, 'day')} · Removed {formatDate(broker.removedAt)}
          {lastScannedAt && (
            <>
              {' '}
              · Scanned <TimeAgo iso={lastScannedAt} />
            </>
          )}
        </p>
      </div>
      <Badge className={URGENCY[urgency].badge}>
        {urgency === 'overdue' ? 'Was due' : 'Due'} {formatDate(nextRecheckDueAt)}
      </Badge>
      <div className="flex gap-1.5">
        <Button size="sm" onClick={() => inspectBroker(broker.id)}>
          Inspect
        </Button>
        <Button size="sm" icon={RefreshCw} busy={isBusy(BUSY.broker(broker.id))} onClick={() => void rescan(broker)}>
          Re-scan
        </Button>
      </div>
    </li>
  );
}

function RecheckScheduleCard() {
  const { data: schedule, error, retry } = useLiveQuery(() => api.getRecheckSchedule());
  const [isExpanded, setIsExpanded] = useState(false);
  if (!schedule) return error ? <LoadState error={error} onRetry={retry} /> : null;
  // Already in this order: each list has the most urgent first.
  const urgencies = ['overdue', 'dueSoon', 'upcoming'] as const;
  const rows = urgencies.flatMap((urgency) => schedule[urgency].map((broker) => ({ broker, urgency })));
  const shown = isExpanded ? rows : rows.slice(0, SCHEDULE_PREVIEW);
  return (
    <Card>
      <CardHeader
        title="Per-broker re-check schedule"
        subtitle="Each broker has its own cycle (readd_days) after which a removed listing may be back"
      />
      <dl className="mb-4 grid grid-cols-3 gap-2.5">
        {urgencies.map((urgency) => {
          const count = schedule[urgency].length;
          const { label, tone } = URGENCY[urgency];
          return (
            <div key={urgency} className="rounded-lg bg-app/50 px-3 py-2.5 ring-1 ring-line ring-inset">
              <dt className="text-[11px] text-faint">{label}</dt>
              <dd className={cx('mt-0.5 text-xl font-semibold tabular-nums', count ? tone : 'text-faint')}>{count}</dd>
            </div>
          );
        })}
      </dl>
      {rows.length ? (
        <ul>
          {shown.map(({ broker, urgency }) => (
            <ScheduleRow key={broker.id} broker={broker} urgency={urgency} />
          ))}
        </ul>
      ) : (
        <EmptyState icon={CalendarClock} title="Nothing to re-check yet">
          Once a broker removes your listing, the day for another look shows up here.
        </EmptyState>
      )}
      {rows.length > SCHEDULE_PREVIEW && (
        <Button size="sm" variant="ghost" onClick={() => setIsExpanded(!isExpanded)} className="mt-3 w-full">
          {isExpanded ? 'Show fewer' : `Show all ${rows.length}`}
        </Button>
      )}
    </Card>
  );
}

function CaDropCard({ brokers }: { brokers: DataBroker[] | undefined }) {
  const { navigate } = useApp();
  const { openUrl } = useActions();
  const eligibleCount = brokers?.filter((b) => b.caDropEligible).length ?? 0;
  return (
    <Card>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent-soft ring-1 ring-accent/30 ring-inset">
          <Landmark className="size-5" aria-hidden />
        </span>
        <div className="min-w-72 flex-1">
          <h2 className="text-sm font-semibold">California DROP Platform</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            <span className="font-semibold text-ink tabular-nums">
              {eligibleCount} of {plural(brokers?.length ?? 0, 'tracked broker')}
            </span>{' '}
            {eligibleCount === 1 ? 'is' : 'are'} of the kind that California’s Delete Act covers. If you live in California,
            one free, official request at privacy.ca.gov asks every data broker registered with the state to delete your
            data. The app does not submit it for you.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!eligibleCount} onClick={() => navigate('brokers', { brokers: { caDropEligible: true } })}>
            View CA DROP Brokers
          </Button>
          <Button variant="primary" onClick={() => void openUrl(CA_DROP_URL)}>
            Open privacy.ca.gov ↗
          </Button>
        </div>
      </div>
    </Card>
  );
}

export function MonitoringView() {
  const { data: settings, error, retry } = useLiveQuery(() => api.getMonitoringSettings());
  const { data: brokers } = useLiveQuery(() => api.listBrokers());

  if (!settings) {
    return (
      <View>
        <LoadState error={error} onRetry={retry} />
      </View>
    );
  }
  // Listings that are back come first: listBrokers sorts by urgency.
  const reappeared = brokers?.filter((b) => b.status === 'relisted' || b.reappearanceCount > 0);

  return (
    <View>
      <HeroCard settings={settings} />
      <RecheckScheduleCard />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <MonitoringSettingsCard title="Monitoring settings" settings={settings} />
        <Card>
          <CardHeader title="Reappearance protection" subtitle="Brokers that listed you again after a removal" />
          {reappeared?.length === 0 ? (
            <EmptyState icon={ShieldCheck} title="Nothing has come back">
              Brokers that re-list you will show up here.
            </EmptyState>
          ) : (
            <ul>
              {reappeared?.map((broker) => (
                <ReappearanceRow key={broker.id} broker={broker} />
              ))}
            </ul>
          )}
        </Card>
      </div>
      <CaDropCard brokers={brokers} />
    </View>
  );
}
