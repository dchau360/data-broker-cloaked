import {
  AppWindow, ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, FlaskConical, Landmark, Link2, ListChecks, Lock, MailCheck, Plus,
  RefreshCw, ScanEye, SearchX, ShieldOff, TriangleAlert, Zap,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { getKnownOptOutUrl } from '../../core/catalog';
import { submissionProgress } from '../../shared/email-submissions';
import {
  BROKER_CATEGORIES,
  BROKER_PRIORITIES,
  type BrokerCategory,
  type BrokerPriority,
  type BrokerStatus,
  type DataBroker,
  REMOVAL_TIERS,
  RISK_LEVELS,
  type RemovalTier,
  type RiskLevel,
} from '../../shared/types';
import { AddCustomBrokerModal } from '../components/brokers/AddCustomBrokerModal';
import { CaDropBadge } from '../components/brokers/CaDrop';
import { OptOutAlerts, hasLinkWarning, hasPageChange } from '../components/brokers/OptOutAlerts';
import { RegistryBanner } from '../components/brokers/RegistryBanner';
import { AsksMoreIcon, Badge, BrokerStatusBadge, PriorityBadge, TierBadge } from '../components/ui/Badges';
import { Button } from '../components/ui/Button';
import { EmptyState, LoadState } from '../components/ui/Card';
import { SearchInput, SegmentedControl, Select } from '../components/ui/Fields';
import { FilterTab } from '../components/ui/FilterTab';
import { Monogram } from '../components/ui/Monogram';
import { TimeAgo } from '../components/ui/TimeAgo';
import { View } from '../components/ui/View';
import { type BrokerPreset, useApp, useLiveQuery } from '../context/AppContext';
import { BUSY, useActions } from '../context/useActions';
import { api } from '../lib/api';
import {
  BROKER_SORT_KEYS,
  BROKER_SORTS,
  type BrokerSort,
  type BrokerSortKey,
  buildBasicOptOutQueue,
  reverseSort,
  sortBrokers,
  startSort,
} from '../lib/broker-sort';
import { cx } from '../lib/cx';
import {
  CATEGORY_LABELS, METHOD_LABELS, PRIORITY_STYLES, RISK_STYLES, STATUS_STYLES, SUBMISSION_METHOD_STYLES, TIER_STYLES, formatDate, plural,
} from '../lib/format';

const STATUS_TABS: BrokerStatus[] = [
  'exposed',
  'relisted',
  'manual_check',
  'action_required',
  'in_progress',
  'queued',
  'removed',
  'skipped',
  'clear',
  'unscanned',
  'defunct',
];
const CATEGORY_OPTIONS = [
  { value: 'all' as const, label: 'All categories' },
  ...BROKER_CATEGORIES.map((value) => ({ value, label: CATEGORY_LABELS[value] })),
];
const RISK_OPTIONS = [
  { value: 'all' as const, label: 'Any risk' },
  ...RISK_LEVELS.map((value) => ({ value, label: `${RISK_STYLES[value].label} risk` })),
];
const TIER_OPTIONS = [
  { value: 'all' as const, label: 'All Tiers' },
  ...REMOVAL_TIERS.map((value) => ({ value, label: TIER_STYLES[value].label })),
];

const PRIORITY_OPTIONS = [
  { value: 'all' as const, label: 'All' },
  ...BROKER_PRIORITIES.map((value) => ({ value, label: PRIORITY_STYLES[value].label })),
];

const SORT_OPTIONS = BROKER_SORT_KEYS.map((value) => ({ value, label: `Sort: ${BROKER_SORTS[value].label}` }));

type Monitor = 'all' | 'link' | 'page';
const MONITOR_OPTIONS: { value: Monitor; label: string }[] = [
  { value: 'all', label: 'All links & pages' },
  { value: 'link', label: 'Broken / Redirect Warning' },
  { value: 'page', label: 'Page Changed' },
];
const matchesMonitor = (monitor: Monitor, broker: DataBroker) =>
  monitor === 'all' || (monitor === 'link' ? hasLinkWarning(broker) : hasPageChange(broker));

/** Links opened by one click on "Check Links". */
const LINK_BATCH = 50;

/** Rendering every broker of the full registry at once would make each update slow. */
const PAGE_SIZE = 50;

const isRemovable = (broker: DataBroker) => broker.status === 'exposed' || broker.status === 'relisted';

interface ExposedProps {
  fields: string[];
  preview: Record<string, string>;
}

function Chips({ fields, preview, max, className }: ExposedProps & { max: number; className: string }) {
  const describe = (field: string) => (preview[field] ? `${field}: ${preview[field]}` : field);
  const hidden = fields.slice(max);
  return (
    <span className={cx('gap-1', className)}>
      {fields.slice(0, max).map((field) => (
        <span key={field} title={describe(field)} className="rounded-md bg-white/5 px-1.5 py-0.5 text-[11px] whitespace-nowrap text-muted">
          {field}
        </span>
      ))}
      {hidden.length > 0 && (
        <span title={hidden.map(describe).join('\n')} className="rounded-md bg-white/5 px-1.5 py-0.5 text-[11px] text-faint tabular-nums">
          +{hidden.length}
        </span>
      )}
    </span>
  );
}

/** One chip and a count, or two chips where the window is wide enough. */
function ExposedChips({ fields, preview }: ExposedProps) {
  if (!fields.length) return <span className="text-faint">—</span>;
  return (
    <>
      <Chips fields={fields} preview={preview} max={1} className="flex 2xl:hidden" />
      <Chips fields={fields} preview={preview} max={2} className="hidden 2xl:flex" />
    </>
  );
}

function ActivityCell({ broker }: { broker: DataBroker }) {
  if (broker.estimatedCompletionAt) {
    return (
      <>
        <span className="block">ETA {formatDate(broker.estimatedCompletionAt)}</span>
        <span className="block text-[11px] text-faint">Sent {formatDate(broker.requestSentAt)}</span>
      </>
    );
  }
  if (broker.status === 'removed') return <>Removed {formatDate(broker.removedAt)}</>;
  if (broker.status === 'action_required') return <>Sent {formatDate(broker.requestSentAt)}</>;
  if (!broker.lastScannedAt) return <>Not scanned yet</>;
  return (
    <>
      Scanned <TimeAgo iso={broker.lastScannedAt} />
    </>
  );
}

/** How many of the user's email addresses the broker was given. Below the status, where it makes no column wider. */
function SubmittedEmails({ broker: { submittedEmails } }: { broker: DataBroker }) {
  const { profile } = useApp();
  if (!submittedEmails.length) return null;
  const { emails, submittedCount, isComplete } = submissionProgress(profile?.emails ?? [], submittedEmails);
  // A share of one says nothing, and an alias is not one of the profile's own.
  const label = submittedCount && emails.length > 1 ? `${submittedCount}/${emails.length} emails` : `${plural(submittedEmails.length, 'email')} sent`;
  const list = submittedEmails.map(
    ({ email, submittedAt, method = 'guided_form' }) => `${email} — ${formatDate(submittedAt)} (${SUBMISSION_METHOD_STYLES[method].label})`,
  );
  return (
    <span
      title={['Submitted to this broker:', ...list].join('\n')}
      className={cx('mt-0.5 flex items-center gap-1 pl-0.5 text-[11px] whitespace-nowrap tabular-nums', isComplete ? 'text-protected' : 'text-faint')}
    >
      <MailCheck className="size-3 shrink-0" aria-hidden />
      {label}
    </span>
  );
}

function RowAction({ broker }: { broker: DataBroker }) {
  const { inspectBroker, isBusy } = useApp();
  const { requestRemoval, rescan, openGuided } = useActions();
  const busy = isBusy(BUSY.broker(broker.id));
  if (isRemovable(broker) && broker.removalTier === 'sensitive') {
    // Its inspector opens on the safety check, where the user decides whether to share.
    return (
      <Button size="sm" icon={Lock} busy={busy} title="Review what it asks for first" onClick={() => inspectBroker(broker.id)}>
        Request Removal
      </Button>
    );
  }
  if (isRemovable(broker)) {
    return (
      <Button size="sm" variant="primary" icon={ShieldOff} busy={busy} onClick={() => void requestRemoval(broker)}>
        Request Removal
      </Button>
    );
  }
  if (broker.status === 'manual_check') {
    return (
      <Button
        size="sm"
        icon={AppWindow}
        busy={busy}
        title={broker.lastCheckNote ?? 'Check your listing and opt out on the real site, in the built-in browser'}
        onClick={() => void openGuided(broker)}
      >
        Guided Opt-Out
      </Button>
    );
  }
  if (broker.status === 'skipped') {
    return (
      <Button size="sm" variant="ghost" icon={ScanEye} busy={busy} onClick={() => inspectBroker(broker.id)}>
        Revisit
      </Button>
    );
  }
  if (broker.status === 'action_required') {
    return (
      <Button size="sm" variant="warn" icon={TriangleAlert} busy={busy} onClick={() => inspectBroker(broker.id)}>
        Verify Now
      </Button>
    );
  }
  return (
    <Button size="sm" variant="ghost" icon={RefreshCw} busy={busy} onClick={() => void rescan(broker)}>
      {broker.lastScannedAt ? 'Re-scan' : 'Scan'}
    </Button>
  );
}

function BrokerRow({ broker }: { broker: DataBroker }) {
  const { inspectBroker, inspectedBrokerId } = useApp();
  return (
    <tr
      onClick={() => inspectBroker(broker.id)}
      className={cx(
        'cursor-pointer border-t border-line transition-colors hover:bg-hover',
        inspectedBrokerId === broker.id && 'bg-hover',
      )}
    >
      <td className="w-full max-w-0 py-2 pr-3 pl-4">
        <div className="flex items-center gap-2.5">
          <Monogram name={broker.name} />
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {/* The row is a shortcut for the mouse; this button serves the keyboard. It bubbles to the row. */}
              <button type="button" className="truncate font-medium hover:underline">
                {broker.name}
              </button>
              {broker.isCustom && <Badge className="bg-accent/12 text-accent-soft ring-accent/30">Custom</Badge>}
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <span className="flex shrink-0 items-center gap-1 xl:hidden">
                <TierBadge tier={broker.removalTier} short />
                <AsksMoreIcon broker={broker} />
              </span>
              <span className="truncate text-xs text-faint">{broker.domain}</span>
            </div>
            <OptOutAlerts broker={broker} className="mt-1" />
          </div>
        </div>
      </td>
      <td className="hidden px-3 text-xs whitespace-nowrap text-muted xl:table-cell" title={`Opt-out: ${METHOD_LABELS[broker.optOutMethod]}`}>
        <span className="block">{CATEGORY_LABELS[broker.category]}</span>
        {/* Narrow windows have it in the inspector only. */}
        {broker.caDropEligible && (
          <span className="mt-0.5 block">
            <CaDropBadge />
          </span>
        )}
      </td>
      <td className="hidden px-3 xl:table-cell">
        <span className="flex items-center gap-1.5">
          <TierBadge tier={broker.removalTier} short />
          <AsksMoreIcon broker={broker} />
        </span>
      </td>
      <td className="px-3">
        <PriorityBadge priority={broker.priority} />
        <span className="mt-0.5 block pl-0.5 text-[11px] whitespace-nowrap text-faint">{RISK_STYLES[broker.riskLevel].label} risk</span>
      </td>
      {/* Between `xl` and this width, the table would not fit with it. */}
      <td className="hidden px-3 min-[1340px]:table-cell">
        <ExposedChips fields={broker.exposedFields} preview={broker.exposedDataPreview} />
      </td>
      <td className="px-3">
        <BrokerStatusBadge status={broker.status} />
        <SubmittedEmails broker={broker} />
      </td>
      <td className="px-3 text-xs whitespace-nowrap text-muted tabular-nums">
        <ActivityCell broker={broker} />
      </td>
      <td className="py-2 pr-4 pl-3 text-right" onClick={(event) => event.stopPropagation()}>
        <RowAction broker={broker} />
      </td>
    </tr>
  );
}

/** A column header that sorts by the first of its keys. While the list is sorted by any of them, it reverses the order. */
function SortHeader({
  label,
  keys,
  sort,
  onSort,
  className,
}: {
  label: string;
  keys: [BrokerSortKey, ...BrokerSortKey[]];
  sort: BrokerSort;
  onSort(sort: BrokerSort): void;
  className?: string;
}) {
  const isActive = keys.includes(sort.key);
  const next = isActive ? reverseSort(sort) : startSort(keys[0]);
  const Icon = !isActive ? ArrowUpDown : sort.direction === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      aria-sort={isActive ? (sort.direction === 'asc' ? 'ascending' : 'descending') : undefined}
      className={cx('px-3 font-medium whitespace-nowrap', className)}
    >
      <button
        type="button"
        title={`Sort by ${BROKER_SORTS[next.key].label}: ${BROKER_SORTS[next.key][next.direction]}`}
        onClick={() => onSort(next)}
        className={cx(
          // The icon hangs into the gap between columns, so that it makes no column wider.
          'group -mr-4 inline-flex h-7 items-center gap-1 rounded transition-colors hover:text-ink',
          isActive && 'text-ink',
        )}
      >
        {label}
        <Icon
          className={cx(
            'size-3 shrink-0 transition-opacity',
            isActive ? 'text-accent-soft' : 'opacity-0 group-hover:opacity-70 group-focus-visible:opacity-70',
          )}
          aria-hidden
        />
      </button>
    </th>
  );
}

/** Mount with a new key to apply another preset. */
export function BrokersView({ preset }: { preset?: BrokerPreset }) {
  const { isBusy } = useApp();
  const { bulkRemove, simulateResponses, checkLinks, startQueue } = useActions();
  const { data: brokers, error, retry } = useLiveQuery(() => api.listBrokers());
  const [search, setSearch] = useState('');
  const [statuses, setStatuses] = useState<BrokerStatus[]>(preset?.statuses ?? []);
  const [category, setCategory] = useState<BrokerCategory | 'all'>(preset?.category ?? 'all');
  const [riskLevel, setRiskLevel] = useState<RiskLevel | 'all'>(preset?.riskLevel ?? 'all');
  const [removalTier, setRemovalTier] = useState<RemovalTier | 'all'>(preset?.removalTier ?? 'all');
  const [priority, setPriority] = useState<BrokerPriority | 'all'>(preset?.priority ?? 'all');
  const [monitor, setMonitor] = useState<Monitor>('all');
  const [isDropOnly, setIsDropOnly] = useState(preset?.caDropEligible ?? false);
  const [isAdding, setIsAdding] = useState(false);
  const [sort, setSort] = useState<BrokerSort>(() => startSort('status'));
  /** The page belongs to one set of filters: any other set starts on its first page. */
  const [paging, setPaging] = useState({ filters: '', page: 1 });
  const listRef = useRef<HTMLDivElement>(null);

  if (!brokers) {
    return (
      <View>
        <LoadState error={error} onRetry={retry} />
      </View>
    );
  }

  const needle = search.trim().toLowerCase();
  // Everything but the status filter, so that each tab can show how many it would list.
  const inScope = brokers.filter(
    (b) =>
      (category === 'all' || b.category === category) &&
      (riskLevel === 'all' || b.riskLevel === riskLevel) &&
      (removalTier === 'all' || b.removalTier === removalTier) &&
      (priority === 'all' || b.priority === priority) &&
      matchesMonitor(monitor, b) &&
      (!isDropOnly || b.caDropEligible) &&
      (!needle || [b.name, b.domain, b.notes].some((text) => text?.toLowerCase().includes(needle))),
  );
  const visible = sortBrokers(statuses.length ? inScope.filter((b) => statuses.includes(b.status)) : inScope, sort);
  const removable = inScope.filter(isRemovable);
  const basicCount = removable.filter((b) => b.removalTier === 'basic').length;
  const basicQueue = buildBasicOptOutQueue(visible);
  const isScoped = inScope.length < brokers.length;
  const isFiltered = isScoped || statuses.length > 0;

  const filters = JSON.stringify([needle, statuses, category, riskLevel, removalTier, priority, monitor, isDropOnly]);
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  // The list can get shorter while a later page is open.
  const page = paging.filters === filters ? Math.min(paging.page, pageCount) : 1;
  const firstIndex = (page - 1) * PAGE_SIZE;
  const shown = visible.slice(firstIndex, firstIndex + PAGE_SIZE);
  const goToPage = (next: number) => {
    setPaging({ filters, page: next });
    listRef.current?.scrollIntoView({ block: 'start' });
  };

  const changeSort = (next: BrokerSort) => {
    setSort(next);
    setPaging({ filters, page: 1 });
  };

  // Those not checked for the longest time come first, so that each click moves on to the next ones.
  const checkable = visible
    .filter((b) => getKnownOptOutUrl(b))
    .sort((a, b) => (a.linkCheckedAt ?? '').localeCompare(b.linkCheckedAt ?? ''));
  const checkShownLinks = () =>
    checkLinks({ limit: LINK_BATCH, ...(isFiltered && { brokerIds: checkable.map((b) => b.id) }) });

  const resetFilters = () => {
    setSearch('');
    setStatuses([]);
    setCategory('all');
    setRiskLevel('all');
    setRemovalTier('all');
    setPriority('all');
    setMonitor('all');
    setIsDropOnly(false);
  };

  return (
    <View>
      <RegistryBanner starterCount={brokers.filter((b) => !b.isCustom).length} />
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          value={search}
          onChange={setSearch}
          label="Search brokers"
          placeholder="Search by name, domain or note"
          className="min-w-48 flex-1"
        />
        <div className="flex flex-wrap gap-2">
          <Button icon={Plus} onClick={() => setIsAdding(true)}>
            Submit Custom Site
          </Button>
          <Button icon={FlaskConical} busy={isBusy(BUSY.simulate)} onClick={() => void simulateResponses()}>
            Simulate Responses
          </Button>
          <Button
            icon={ListChecks}
            disabled={!basicQueue.length}
            busy={isBusy(BUSY.guided)}
            title={
              'Steps through the Basic Info Only sites in this list one by one in the Guided Browser. ' +
              'Fills in your basic info on each page, and moves on to the next site when you record a result.'
            }
            className="bg-accent/15! text-accent-soft! ring-accent/40! enabled:hover:bg-accent/25!"
            onClick={() => void startQueue(basicQueue)}
          >
            Basic Queue ({basicQueue.length})
          </Button>
          <Button
            variant="primary"
            icon={Zap}
            disabled={!basicCount}
            busy={isBusy(BUSY.bulk)}
            title={`${isScoped ? 'Only brokers that match the search and filters. ' : ''}Brokers requiring private info are held back for your review.`}
            // Includes the sensitive ones, so that the result says how many were held back.
            onClick={() => void bulkRemove(isScoped ? { brokerIds: removable.map((b) => b.id) } : undefined)}
          >
            Remove Basic Exposed ({basicCount})
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-1 flex-wrap items-center gap-0.5" role="group" aria-label="Status">
          <FilterTab label="All" count={inScope.length} selected={!statuses.length} onSelect={() => setStatuses([])} />
          {STATUS_TABS.map((status) => {
            const count = inScope.filter((b) => b.status === status).length;
            // Most lists have none, so the tab would only take up room.
            if (status === 'defunct' && !statuses.includes(status) && !brokers.some((b) => b.status === status)) return null;
            return (
              <FilterTab
                key={status}
                label={STATUS_STYLES[status].label}
                dot={STATUS_STYLES[status].dot}
                count={count}
                selected={statuses.includes(status)}
                highlight={status === 'manual_check' && count > 0}
                onSelect={() => setStatuses([status])}
              />
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl label="Removal tier" value={removalTier} options={TIER_OPTIONS} onChange={setRemovalTier} />
        <Select aria-label="Category" value={category} options={CATEGORY_OPTIONS} onChange={setCategory} className="w-37" />
        <Select aria-label="Risk level" value={riskLevel} options={RISK_OPTIONS} onChange={setRiskLevel} className="w-28" />
        <span className="flex items-center gap-1.5 text-xs text-faint">
          Priority
          <SegmentedControl label="Priority" value={priority} options={PRIORITY_OPTIONS} onChange={setPriority} />
        </span>
        <Select aria-label="Opt-out links and pages" value={monitor} options={MONITOR_OPTIONS} onChange={setMonitor} className="w-53" />
        <button
          type="button"
          aria-pressed={isDropOnly}
          title="Only brokers of the kind that one California DROP request should reach"
          onClick={() => setIsDropOnly((value) => !value)}
          className={cx(
            'inline-flex h-7.5 items-center gap-1.5 rounded-full px-3 text-xs font-medium whitespace-nowrap ring-1 transition-colors ring-inset',
            isDropOnly ? 'bg-accent/18 text-ink ring-accent/40' : 'text-muted ring-line-strong hover:bg-hover hover:text-ink',
          )}
        >
          <Landmark className="size-3.5" aria-hidden />
          CA DROP
        </button>
        <div className="flex items-center gap-1" role="group" aria-label="Sort">
          <Select
            aria-label="Sort by"
            value={sort.key}
            options={SORT_OPTIONS}
            onChange={(key) => changeSort(startSort(key))}
            className="w-44"
          />
          <Button
            icon={sort.direction === 'asc' ? ArrowUp : ArrowDown}
            aria-label={`${sort.direction === 'asc' ? 'Ascending' : 'Descending'}: ${BROKER_SORTS[sort.key][sort.direction]}. Reverse order`}
            title={`${BROKER_SORTS[sort.key][sort.direction]}. Click to reverse.`}
            onClick={() => changeSort(reverseSort(sort))}
            className="w-17"
          >
            {sort.direction === 'asc' ? 'Asc' : 'Desc'}
          </Button>
        </div>
        <Button
          icon={Link2}
          busy={isBusy(BUSY.links())}
          disabled={!checkable.length}
          title={`Checks opt-out URLs and automatically marks parked/for-sale or dead domains as Defunct. Opens up to ${LINK_BATCH} links${isFiltered ? ' of the brokers listed below' : ''}, those checked longest ago first. Sends nothing about you.`}
          onClick={() => void checkShownLinks()}
          className="ml-auto"
        >
          Check Links
        </Button>
      </div>

      <div ref={listRef} className="overflow-clip rounded-xl border border-line bg-card">
        {visible.length ? (
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 z-10 bg-chrome text-left text-xs text-faint shadow-[0_1px_0_var(--color-line)]">
              <tr className="h-9">
                <SortHeader label="Broker" keys={['name']} sort={sort} onSort={changeSort} className="pl-4" />
                <SortHeader label="Category" keys={['category']} sort={sort} onSort={changeSort} className="hidden xl:table-cell" />
                <SortHeader label="Data Sharing" keys={['tier']} sort={sort} onSort={changeSort} className="hidden xl:table-cell" />
                <SortHeader label="Priority / Risk" keys={['priority', 'risk']} sort={sort} onSort={changeSort} />
                <th className="hidden px-3 font-medium whitespace-nowrap min-[1340px]:table-cell">Exposed data</th>
                <SortHeader label="Status" keys={['status']} sort={sort} onSort={changeSort} />
                <SortHeader label="Activity" keys={['lastScanned']} sort={sort} onSort={changeSort} />
                <th className="pr-4 pl-3 text-right font-medium">Action</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((broker) => (
                <BrokerRow key={broker.id} broker={broker} />
              ))}
            </tbody>
          </table>
        ) : (
          <EmptyState
            icon={SearchX}
            title="No brokers match"
            action={isFiltered && <Button onClick={resetFilters}>Clear filters</Button>}
          >
            Try another status, category or search term.
          </EmptyState>
        )}
      </div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-faint tabular-nums" role="status">
          {shown.length
            ? `Showing ${firstIndex + 1}–${firstIndex + shown.length} of ${visible.length}`
            : 'Showing 0'}
          {isFiltered && ` (${plural(brokers.length, 'broker')} in total)`}
        </p>
        {pageCount > 1 && (
          <nav aria-label="Broker pages" className="flex items-center gap-2">
            <Button size="sm" icon={ChevronLeft} disabled={page === 1} onClick={() => goToPage(page - 1)}>
              Previous
            </Button>
            <span className="text-xs text-muted tabular-nums">
              Page {page} of {pageCount}
            </span>
            <Button size="sm" disabled={page === pageCount} onClick={() => goToPage(page + 1)}>
              Next
              <ChevronRight className="size-3.5" aria-hidden />
            </Button>
          </nav>
        )}
      </div>

      <AddCustomBrokerModal open={isAdding} onClose={() => setIsAdding(false)} />
    </View>
  );
}
