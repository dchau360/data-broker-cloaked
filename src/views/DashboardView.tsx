import {
  ArrowRight,
  Fingerprint,
  FlaskConical,
  Globe,
  Hourglass,
  EyeOff,
  ListChecks,
  Lock,
  type LucideIcon,
  PhoneOff,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Skull,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import {
  type ActivityItem,
  BROKER_CATEGORIES,
  type BrokerStatus,
  type DashboardOverview,
  type ScoreBreakdown,
} from '../../shared/types';
import { RemovalTimeline } from '../components/RemovalTimeline';
import { RiskBadge } from '../components/ui/Badges';
import { Button } from '../components/ui/Button';
import { Card, CardHeader, EmptyState, LoadState } from '../components/ui/Card';
import { Monogram } from '../components/ui/Monogram';
import { ScoreRing } from '../components/ui/ScoreRing';
import { TimeAgo } from '../components/ui/TimeAgo';
import { InfoTip } from '../components/ui/Tooltip';
import { View } from '../components/ui/View';
import { type BrokerPreset, type ViewRoute, useApp, useLiveQuery } from '../context/AppContext';
import { BUSY, useActions } from '../context/useActions';
import { api } from '../lib/api';
import { buildBasicOptOutQueue } from '../lib/broker-sort';
import { cx } from '../lib/cx';
import { CATEGORY_LABELS, STATUS_STYLES, formatDate, plural, scoreTone } from '../lib/format';

// ---------------------------------------------------------------- Score

const PILLARS: { key: keyof ScoreBreakdown; label: string; about: string }[] = [
  {
    key: 'brokerRemoval',
    label: 'Broker Removal',
    about: 'Share of brokers that no longer list you. High-risk brokers count more, and pending requests earn part credit.',
  },
  {
    key: 'aliasHygiene',
    label: 'Alias Hygiene',
    about: 'Full marks for five active aliases, with none of them attracting spam.',
  },
  {
    key: 'breachRemediation',
    label: 'Breach Remediation',
    about: 'How much of the clean-up checklist is done for each breach. Severe breaches count more.',
  },
  {
    key: 'spamProtection',
    label: 'Spam Protection',
    about: 'How many Call & Text Guard protections are switched on.',
  },
];

function ScoreCard({ overview }: { overview: DashboardOverview }) {
  const tone = scoreTone(overview.privacyScore);
  return (
    <Card className="relative flex flex-col">
      <CardHeader
        title="Privacy protection score"
        action={<span className={cx('text-xs font-medium', tone.text)}>{tone.label}</span>}
      />
      <div className="flex flex-1 items-center gap-6">
        <ScoreRing score={overview.privacyScore} />
        <ul className="min-w-0 flex-1 space-y-3">
          {PILLARS.map(({ key, label, about }) => {
            const { score, weight, points, explanation } = overview.scoreBreakdown[key];
            return (
              <li key={key}>
                <div className="flex items-center gap-1 text-xs">
                  <span className="font-medium">{label}</span>
                  <InfoTip label={label} text={about} />
                  <span className="ml-auto text-faint tabular-nums">
                    <span className="font-semibold text-ink">{Math.round(points)}</span> / {weight}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/8">
                  <div
                    className={cx('h-full rounded-full transition-[width] duration-700', scoreTone(score).bar)}
                    style={{ width: `${score}%` }}
                  />
                </div>
                <p className="mt-1 truncate text-[11px] text-faint" title={explanation}>
                  {explanation}
                </p>
              </li>
            );
          })}
        </ul>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-line pt-3.5 text-xs">
        <div>
          <dt className="text-faint">Estimated completion</dt>
          <dd className="mt-0.5 font-medium tabular-nums">
            {formatDate(overview.estimatedCompletionDate, 'Nothing open')}
          </dd>
        </div>
        <div>
          <dt className="text-faint">Last full scan</dt>
          <dd className="mt-0.5 font-medium">
            {overview.lastFullScanAt ? <TimeAgo iso={overview.lastFullScanAt} /> : 'Never'}
          </dd>
        </div>
      </dl>
    </Card>
  );
}

// ---------------------------------------------------------------- Quick actions & pipeline

const PIPELINE: { label: string; statuses: BrokerStatus[]; dot: string }[] = [
  { label: 'Removed', statuses: ['removed'], dot: STATUS_STYLES.removed.dot },
  { label: 'In Progress', statuses: ['in_progress', 'queued'], dot: STATUS_STYLES.in_progress.dot },
  { label: 'Action Required', statuses: ['action_required'], dot: STATUS_STYLES.action_required.dot },
  { label: 'Exposed', statuses: ['exposed'], dot: STATUS_STYLES.exposed.dot },
  { label: 'Re-listed', statuses: ['relisted'], dot: STATUS_STYLES.relisted.dot },
  { label: 'Needs Check', statuses: ['manual_check'], dot: STATUS_STYLES.manual_check.dot },
  { label: 'Skipped', statuses: ['skipped'], dot: STATUS_STYLES.skipped.dot },
  { label: 'Clear', statuses: ['clear'], dot: STATUS_STYLES.clear.dot },
  { label: 'Not Scanned', statuses: ['unscanned'], dot: STATUS_STYLES.unscanned.dot },
  { label: 'Defunct', statuses: ['defunct'], dot: STATUS_STYLES.defunct.dot },
];

const countOf = (overview: DashboardOverview, statuses: BrokerStatus[]) =>
  statuses.reduce((sum, status) => sum + overview.brokersByStatus[status], 0);

function ActionTile({
  icon: Icon,
  title,
  description,
  onClick,
  busy,
  disabled,
  primary,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  onClick(): void;
  busy?: boolean;
  disabled?: boolean;
  primary?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || disabled}
      className={cx(
        'flex flex-col items-start rounded-xl p-3.5 text-left ring-1 transition-colors ring-inset disabled:opacity-50',
        primary
          ? 'bg-accent-fill ring-white/15 enabled:hover:bg-accent'
          : 'bg-white/4 ring-line-strong enabled:hover:bg-hover',
      )}
    >
      <Icon className={cx('size-4.5', primary ? 'text-white' : 'text-accent-soft', busy && 'animate-pulse')} aria-hidden />
      <span className="mt-3 text-[13px] font-semibold">{title}</span>
      <span className={cx('mt-0.5 text-xs leading-snug', primary ? 'text-white/85' : 'text-faint')}>{description}</span>
    </button>
  );
}

function PipelineCard({ overview }: { overview: DashboardOverview }) {
  const { navigate, startScan, scan, isBusy } = useApp();
  const { bulkRemove, simulateResponses, startQueue } = useActions();
  const { data: brokers = [] } = useLiveQuery(() => api.listBrokers());
  const basicQueue = buildBasicOptOutQueue(brokers);
  const pending = countOf(overview, ['in_progress', 'queued']);
  const { basicOpenCount, sensitiveOpenCount, skippedBrokersCount } = overview;
  // Most users have no defunct broker, so it is listed only when there is one.
  const listed = PIPELINE.filter(({ statuses }) => !statuses.includes('defunct') || overview.brokersByStatus.defunct > 0);
  const tiers: { label: string; count: number; icon: LucideIcon; tone: string; preset: BrokerPreset }[] = [
    {
      label: 'Basic Info',
      count: basicOpenCount,
      icon: ShieldCheck,
      tone: 'text-protected',
      preset: { statuses: ['exposed', 'relisted'], removalTier: 'basic' },
    },
    {
      label: 'Requires Private Info',
      count: sensitiveOpenCount,
      icon: Lock,
      tone: 'text-warn',
      preset: { statuses: ['exposed', 'relisted', 'action_required'], removalTier: 'sensitive' },
    },
    { label: 'Skipped', count: skippedBrokersCount, icon: EyeOff, tone: 'text-muted', preset: { statuses: ['skipped'] } },
  ];

  return (
    <Card className="flex flex-col">
      <CardHeader title="Removal pipeline" subtitle="Scans check the live sites. Broker replies are simulated on this device" />
      <div className={cx('grid flex-1 gap-2.5', basicQueue.length ? 'grid-cols-2' : 'grid-cols-3')}>
        <ActionTile
          primary
          icon={Zap}
          title="Remove Basic Exposed"
          description={basicOpenCount ? `Queue ${plural(basicOpenCount, 'request')}, no private info needed` : 'No basic listing is exposed'}
          disabled={!basicOpenCount}
          busy={isBusy(BUSY.bulk)}
          onClick={() => void bulkRemove()}
        />
        {basicQueue.length > 0 && (
          <ActionTile
            icon={ListChecks}
            title={`Start Basic Opt-Out Queue (${basicQueue.length})`}
            description="Step through the sites one by one, with your basic info filled in"
            busy={isBusy(BUSY.guided)}
            onClick={() => void startQueue(basicQueue)}
          />
        )}
        <ActionTile
          icon={FlaskConical}
          title="Simulate Broker Responses"
          description={pending ? `Advance up to 5 of ${pending} pending` : 'No requests are pending'}
          disabled={!pending}
          busy={isBusy(BUSY.simulate)}
          onClick={() => void simulateResponses()}
        />
        <ActionTile
          icon={Radar}
          title="Run Exposure Scan"
          description="Search the live broker sites"
          busy={scan.phase === 'running'}
          onClick={startScan}
        />
      </div>

      <div className="mt-4">
        <h3 className="mb-1.5 text-xs font-medium text-muted">Open exposures by what they ask for</h3>
        <div className="grid grid-cols-3 gap-2.5">
          {tiers.map(({ label, count, icon: Icon, tone, preset }) => (
            <button
              key={label}
              type="button"
              onClick={() => navigate('brokers', { brokers: preset })}
              className="flex h-9 min-w-0 items-center gap-2 rounded-lg bg-white/3 px-2.5 text-xs text-muted ring-1 ring-line transition-colors ring-inset hover:bg-hover hover:text-ink"
            >
              <Icon className={cx('size-3.5 shrink-0', tone)} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-left" title={label}>
                {label}
              </span>
              <span className="font-semibold text-ink tabular-nums">{count}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4">
        <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden>
          {PIPELINE.map(({ label, statuses, dot }) => {
            const count = countOf(overview, statuses);
            return (
              count > 0 && (
                <div
                  key={label}
                  title={`${label}: ${count}`}
                  className={cx('min-w-1 transition-[flex-grow] duration-500', dot)}
                  style={{ flexGrow: count, flexBasis: 0 }}
                />
              )
            );
          })}
        </div>
        <ul className="mt-3 grid grid-cols-3 gap-x-2 gap-y-0.5">
          {listed.map(({ label, statuses, dot }) => (
            <li key={label}>
              <button
                type="button"
                onClick={() => navigate('brokers', { brokers: { statuses } })}
                className="flex h-7 w-full items-center gap-2 rounded-md px-2 text-xs text-muted transition-colors hover:bg-hover hover:text-ink"
              >
                <span className={cx('size-2 rounded-full', dot)} />
                <span className="flex-1 text-left">{label}</span>
                <span className="font-semibold text-ink tabular-nums">{countOf(overview, statuses)}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------- KPIs

function KpiRow({ overview }: { overview: DashboardOverview }) {
  const { navigate } = useApp();
  const kpis: { label: string; hint: string; value: number; icon: LucideIcon; tone: string; open(): void }[] = [
    {
      label: 'Records Removed',
      hint: `No listing found on ${overview.brokersByStatus.clear} more`,
      value: overview.brokersByStatus.removed,
      icon: ShieldCheck,
      tone: 'bg-protected/12 text-protected',
      open: () => navigate('brokers', { brokers: { statuses: ['removed'] } }),
    },
    {
      label: 'Exposed & Re-listed',
      hint: `${overview.brokersByStatus.relisted} came back after removal`,
      value: countOf(overview, ['exposed', 'relisted']),
      icon: ShieldAlert,
      tone: 'bg-danger/12 text-danger',
      open: () => navigate('brokers', { brokers: { statuses: ['exposed', 'relisted'] } }),
    },
    {
      label: 'In Progress / Queued',
      hint: `${overview.brokersByStatus.queued} waiting to be acknowledged`,
      value: countOf(overview, ['in_progress', 'queued']),
      icon: Hourglass,
      tone: 'bg-progress/12 text-progress',
      open: () => navigate('brokers', { brokers: { statuses: ['in_progress', 'queued'] } }),
    },
    {
      label: 'Action Required',
      hint: 'Waiting for your verification',
      value: overview.actionRequiredCount,
      icon: TriangleAlert,
      tone: 'bg-warn/12 text-warn',
      open: () => navigate('action-required'),
    },
  ];
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {kpis.map(({ label, hint, value, icon: Icon, tone, open }) => (
        <button
          key={label}
          type="button"
          onClick={open}
          className="group rounded-xl border border-line bg-card p-4 text-left transition-colors hover:border-line-strong hover:bg-hover"
        >
          <span className="flex items-center gap-2">
            <span className={cx('grid size-7 place-items-center rounded-lg', tone)}>
              <Icon className="size-3.5" aria-hidden />
            </span>
            <span className="flex-1 truncate text-xs font-medium text-muted">{label}</span>
            <ArrowRight
              className="size-3.5 text-faint opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
              aria-hidden
            />
          </span>
          <span className="mt-3 block text-[28px] leading-none font-semibold tracking-tight tabular-nums">{value}</span>
          <span className="mt-1.5 block truncate text-[11px] text-faint tabular-nums">{hint}</span>
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- Breakdowns

const MAX_FIELDS = 7;

function ExposedFieldsCard({ fields }: { fields: DashboardOverview['exposedFieldCounts'] }) {
  const max = fields[0]?.count ?? 1;
  return (
    <Card>
      <CardHeader title="Most exposed data types" subtitle="Open listings that show each one" />
      {fields.length ? (
        <ul className="space-y-3">
          {fields.slice(0, MAX_FIELDS).map(({ field, count }) => (
            <li key={field}>
              <div className="flex justify-between text-xs">
                <span className="text-muted">{field}</span>
                <span className="font-semibold tabular-nums">{count}</span>
              </div>
              <div className="mt-1 h-1.5">
                <div className="h-full rounded-r-[4px] bg-accent" style={{ width: `${(count / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon={ShieldCheck} title="No exposed data" />
      )}
    </Card>
  );
}

function CategoryCard({ categories }: { categories: DashboardOverview['brokersByCategory'] }) {
  const { navigate } = useApp();
  return (
    <Card>
      <CardHeader title="Protection by category" subtitle="Brokers without a listing of you" />
      <ul className="-mx-2 space-y-0.5">
        {BROKER_CATEGORIES.map((category) => {
          const { total, resolved } = categories[category];
          return (
            <li key={category}>
              <button
                type="button"
                onClick={() => navigate('brokers', { brokers: { category } })}
                className="block w-full rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-hover"
              >
                <span className="flex justify-between text-xs">
                  <span className="text-muted">{CATEGORY_LABELS[category]}</span>
                  <span className="text-faint tabular-nums">
                    <span className="font-semibold text-ink">{resolved}</span> of {total}
                  </span>
                </span>
                <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-white/8">
                  <span
                    className="block h-full rounded-full bg-protected transition-[width] duration-700"
                    style={{ width: `${total ? (resolved / total) * 100 : 0}%` }}
                  />
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// ---------------------------------------------------------------- Activity & spotlight

const ACTIVITY: Record<ActivityItem['kind'], { icon: LucideIcon; tone: string; route?: ViewRoute }> = {
  broker: { icon: Globe, tone: 'bg-accent/12 text-accent-soft' },
  breach: { icon: Skull, tone: 'bg-danger/12 text-danger', route: 'dark-web' },
  alias: { icon: Fingerprint, tone: 'bg-progress/12 text-progress', route: 'aliases' },
  spam: { icon: PhoneOff, tone: 'bg-warn/12 text-warn', route: 'call-guard' },
};

function ActivityCard({ items }: { items: ActivityItem[] }) {
  const { navigate, inspectBroker } = useApp();
  return (
    <Card>
      <CardHeader title="Recent activity" />
      <ul className="-mx-2 max-h-96 overflow-y-auto">
        {items.map((item) => {
          const { icon: Icon, tone, route } = ACTIVITY[item.kind];
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => (route ? navigate(route, { entityId: item.entityId }) : inspectBroker(item.entityId))}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-hover"
              >
                <span className={cx('grid size-8 shrink-0 place-items-center rounded-lg', tone)}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{item.title}</span>
                  <span className="block truncate text-xs text-faint">{item.description}</span>
                </span>
                <TimeAgo iso={item.createdAt} className="shrink-0 text-[11px] text-faint tabular-nums" />
              </button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

const MAX_SPOTLIGHT = 4;

function ActionSpotlight({ count }: { count: number }) {
  const { navigate, inspectBroker } = useApp();
  const { data: brokers = [] } = useLiveQuery(() => api.listBrokers({ status: 'action_required' }));
  return (
    <Card className="flex flex-col">
      <CardHeader
        title="Action required"
        subtitle="Brokers that only remove you after a manual step"
        action={
          count > 0 && (
            <Button size="sm" variant="warn" onClick={() => navigate('action-required')}>
              Review {count}
            </Button>
          )
        }
      />
      {count === 0 ? (
        <EmptyState icon={ShieldCheck} title="No manual steps needed" />
      ) : (
        <ul className="space-y-2">
          {brokers.slice(0, MAX_SPOTLIGHT).map((broker) => (
            <li key={broker.id}>
              <button
                type="button"
                onClick={() => inspectBroker(broker.id)}
                className="flex w-full items-center gap-3 rounded-lg bg-white/3 p-3 text-left ring-1 ring-line transition-colors ring-inset hover:bg-hover"
              >
                <Monogram name={broker.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{broker.name}</span>
                  <span className="line-clamp-2 text-xs leading-snug text-faint">{broker.actionRequiredReason}</span>
                </span>
                <RiskBadge risk={broker.riskLevel} suffix="risk" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function DashboardView() {
  const { overview, overviewError, retryOverview } = useApp();
  if (!overview) {
    return (
      <View>
        <LoadState error={overviewError} onRetry={retryOverview} />
      </View>
    );
  }
  return (
    <View>
      <div className="grid gap-4 xl:grid-cols-2">
        <ScoreCard overview={overview} />
        <PipelineCard overview={overview} />
      </div>
      <KpiRow overview={overview} />
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <RemovalTimeline trend={overview.removalTrend} className="col-span-2" />
        <ExposedFieldsCard fields={overview.exposedFieldCounts} />
        <CategoryCard categories={overview.brokersByCategory} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <ActivityCard items={overview.recentActivity} />
        <ActionSpotlight count={overview.actionRequiredCount} />
      </div>
    </View>
  );
}
