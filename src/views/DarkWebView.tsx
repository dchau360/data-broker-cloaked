import { ChevronRight, CircleCheck, Radar, RotateCcw, ShieldCheck, X } from 'lucide-react';
import { useId, useState } from 'react';
import {
  BREACH_SEVERITIES,
  BREACH_STATUSES,
  type BreachSeverity,
  type BreachStatus,
  type BreachUpdate,
  type DarkWebBreach,
  type DarkWebScanResult,
} from '../../shared/types';
import { BreachStatusBadge, SeverityBadge } from '../components/ui/Badges';
import { Button, IconButton } from '../components/ui/Button';
import { Card, EmptyState, LoadState } from '../components/ui/Card';
import { Select } from '../components/ui/Fields';
import { FilterTab } from '../components/ui/FilterTab';
import { Monogram } from '../components/ui/Monogram';
import { View } from '../components/ui/View';
import { useApp, useLiveQuery } from '../context/AppContext';
import { api } from '../lib/api';
import { cx } from '../lib/cx';
import { BREACH_STATUS_STYLES, SEVERITY_STYLES, formatDate, plural } from '../lib/format';
import { useScrollTo } from '../lib/hooks';

const SCAN_KEY = 'dark-web-scan';
const SEVERITY_OPTIONS = [
  { value: 'all' as const, label: 'Any severity' },
  ...BREACH_SEVERITIES.map((value) => ({ value, label: SEVERITY_STYLES[value].label })),
];

function ScanBanner({
  result,
  onOpen,
  onDismiss,
}: {
  result: DarkWebScanResult;
  onOpen(breachId: string): void;
  onDismiss(): void;
}) {
  const { newBreaches, identifiersScanned, unresolvedCount } = result;
  const hasNew = newBreaches.length > 0;
  return (
    <div
      role="status"
      className={cx(
        'mt-5 rounded-xl p-4 ring-1 ring-inset',
        hasNew ? 'bg-danger/8 ring-danger/25' : 'bg-protected/8 ring-protected/25',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="font-semibold">
          {hasNew ? `${plural(newBreaches.length, 'new breach', 'new breaches')} found` : 'No new breaches found'}
        </p>
        <IconButton icon={X} label="Dismiss result" onClick={onDismiss} className="-mt-1.5 -mr-1.5" />
      </div>
      <p className="mt-1 text-xs text-muted">
        Checked {plural(identifiersScanned.length, 'identifier')}. {plural(unresolvedCount, 'breach', 'breaches')} still
        open.
      </p>
      <ul className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Identifiers checked">
        {identifiersScanned.map((identifier) => (
          <li key={identifier} className="rounded-md bg-white/6 px-1.5 py-0.5 text-[11px] text-muted tabular-nums">
            {identifier}
          </li>
        ))}
      </ul>
      {hasNew && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {newBreaches.map((breach) => (
            <Button key={breach.id} size="sm" onClick={() => onOpen(breach.id)}>
              Review {breach.sourceName}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

function HeroCard({ breaches, onOpen }: { breaches: DarkWebBreach[]; onOpen(breachId: string): void }) {
  const { isBusy, runAction, pushToast } = useApp();
  const [result, setResult] = useState<DarkWebScanResult>();
  const scan = () =>
    void runAction(SCAN_KEY, async () => {
      const next = await api.runDarkWebScan();
      setResult(next);
      pushToast({
        tone: next.newBreaches.length ? 'warning' : 'success',
        title: next.newBreaches.length ? 'New breach found' : 'Dark web scan complete',
        description: next.summary,
      });
    });

  const count = (status: BreachStatus) => breaches.filter((b) => b.status === status).length;
  const open = breaches.filter((b) => b.status !== 'resolved');
  const stats = [
    { label: 'Unresolved', value: count('unresolved'), tone: 'text-danger' },
    { label: 'In remediation', value: count('in_remediation'), tone: 'text-progress' },
    { label: 'Resolved', value: count('resolved'), tone: 'text-protected' },
    { label: 'Critical, still open', value: open.filter((b) => b.severity === 'critical').length, tone: 'text-danger' },
    { label: 'High, still open', value: open.filter((b) => b.severity === 'high').length, tone: 'text-warn' },
  ];

  return (
    <Card>
      <div className="flex items-start justify-between gap-6">
        <div className="max-w-xl">
          <h2 className="text-base font-semibold">Turn leaks into closed cases</h2>
          <p className="mt-1.5 leading-relaxed text-muted">
            Looks for the emails and phone numbers on your profile in known breaches, then walks you through the fixes.
            Scans are simulated on this device.
          </p>
        </div>
        <Button variant="primary" icon={Radar} busy={isBusy(SCAN_KEY)} onClick={scan}>
          Scan Dark Web Now
        </Button>
      </div>
      <dl className="mt-5 grid grid-cols-5 gap-4 border-t border-line pt-4">
        {stats.map(({ label, value, tone }) => (
          <div key={label}>
            <dt className="text-xs text-faint">{label}</dt>
            <dd className={cx('mt-1 text-2xl leading-none font-semibold tabular-nums', value ? tone : 'text-muted')}>{value}</dd>
          </div>
        ))}
      </dl>
      {result && <ScanBanner result={result} onOpen={onOpen} onDismiss={() => setResult(undefined)} />}
    </Card>
  );
}

function BreachCard({
  breach,
  expanded,
  highlighted,
  onToggle,
}: {
  breach: DarkWebBreach;
  expanded: boolean;
  highlighted: boolean;
  onToggle(): void;
}) {
  const { isBusy, runAction, pushToast } = useApp();
  const panelId = useId();
  const key = `breach:${breach.id}`;
  const busy = isBusy(key);
  const total = breach.checklist.length;
  const done = breach.checklist.filter((item) => item.completed).length;
  const isResolved = breach.status === 'resolved';

  const update = (input: BreachUpdate) =>
    void runAction(key, async () => {
      const updated = await api.updateBreach(breach.id, input);
      if (updated.status === 'resolved' && !isResolved) {
        pushToast({
          tone: 'success',
          title: `${updated.sourceName} resolved`,
          description: 'Your privacy score has been updated.',
        });
      } else if (input.status === 'unresolved') {
        pushToast({ tone: 'info', title: `${updated.sourceName} reopened`, description: 'Its checklist starts over.' });
      }
    });

  return (
    <li
      id={breach.id}
      className={cx(
        'rounded-xl border bg-card transition-colors',
        highlighted ? 'border-accent/60 ring-1 ring-accent/40' : 'border-line',
      )}
    >
      <div className="flex items-start gap-3 p-4">
        <Monogram name={breach.sourceName} className="size-9" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h3 className="text-sm font-semibold">
              <button type="button" aria-expanded={expanded} aria-controls={panelId} onClick={onToggle} className="text-left hover:underline">
                {breach.sourceName}
              </button>
            </h3>
            <SeverityBadge severity={breach.severity} />
            <BreachStatusBadge status={breach.status} />
          </div>
          <p className="mt-1 text-xs text-faint tabular-nums">
            {breach.domain} · Breached {formatDate(breach.breachDate)} · Discovered {formatDate(breach.discoveredAt)}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-danger/10 px-1.5 py-0.5 text-[11px] font-medium text-danger tabular-nums">
              {breach.exposedIdentifier}
            </span>
            {breach.exposedDataTypes.map((type) => (
              <span key={type} className="rounded-md bg-white/5 px-1.5 py-0.5 text-[11px] text-muted">
                {type}
              </span>
            ))}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {isResolved ? (
            <Button size="sm" icon={RotateCcw} busy={busy} title="Clears the checklist" onClick={() => update({ status: 'unresolved' })}>
              Reopen
            </Button>
          ) : (
            <Button size="sm" icon={CircleCheck} busy={busy} title="Completes the checklist" onClick={() => update({ status: 'resolved' })}>
              Mark Resolved
            </Button>
          )}
          <IconButton
            icon={ChevronRight}
            label={expanded ? `Collapse ${breach.sourceName}` : `Expand ${breach.sourceName}`}
            aria-expanded={expanded}
            aria-controls={panelId}
            onClick={onToggle}
            className={cx('[&>svg]:transition-transform', expanded && '[&>svg]:rotate-90')}
          />
        </div>
      </div>

      <div className="flex items-center gap-3 px-4 pb-4">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/8" aria-hidden>
          <div
            className={cx('h-full rounded-full transition-[width] duration-300', isResolved ? 'bg-protected' : 'bg-progress')}
            style={{ width: `${total ? (100 * done) / total : 0}%` }}
          />
        </div>
        <span className="text-xs text-muted tabular-nums">
          {done} / {total} steps completed
        </span>
      </div>

      <div id={panelId} hidden={!expanded} className="border-t border-line p-4">
        <p className="max-w-3xl leading-relaxed text-muted select-text">{breach.description}</p>
        <h4 className="mt-4 mb-1.5 text-xs font-medium text-faint">Remediation checklist</h4>
        <ul className="-mx-2">
          {breach.checklist.map((item) => (
            <li key={item.id}>
              <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-hover">
                <input
                  type="checkbox"
                  checked={item.completed}
                  disabled={busy}
                  onChange={(event) => update({ checklistItemId: item.id, completed: event.target.checked })}
                  className="size-4 shrink-0 cursor-pointer accent-accent"
                />
                <span className={item.completed ? 'text-faint line-through' : undefined}>{item.label}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}

/** Expands and scrolls to the breach `focusId`. Mount with a new key to focus another one. */
export function DarkWebView({ focusId }: { focusId?: string }) {
  const { data: breaches, error, retry } = useLiveQuery(() => api.listBreaches());
  const [status, setStatus] = useState<BreachStatus | 'all'>('all');
  const [severity, setSeverity] = useState<BreachSeverity | 'all'>('all');
  const [focus, setFocus] = useState(focusId ? { id: focusId } : undefined);
  const [expandedIds, setExpandedIds] = useState<string[]>(focusId ? [focusId] : []);
  useScrollTo(focus, breaches !== undefined);

  if (!breaches) {
    return (
      <View>
        <LoadState error={error} onRetry={retry} />
      </View>
    );
  }

  const inScope = severity === 'all' ? breaches : breaches.filter((b) => b.severity === severity);
  const visible = status === 'all' ? inScope : inScope.filter((b) => b.status === status);
  const resetFilters = () => {
    setStatus('all');
    setSeverity('all');
  };
  const open = (id: string) => {
    resetFilters();
    setExpandedIds((ids) => [...ids.filter((other) => other !== id), id]);
    setFocus({ id });
  };
  const toggle = (id: string) =>
    setExpandedIds((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id]));

  return (
    <View>
      <HeroCard breaches={breaches} onOpen={open} />

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-1 flex-wrap items-center gap-0.5" role="group" aria-label="Status">
          <FilterTab label="All" count={inScope.length} selected={status === 'all'} onSelect={() => setStatus('all')} />
          {BREACH_STATUSES.map((value) => (
            <FilterTab
              key={value}
              label={BREACH_STATUS_STYLES[value].label}
              dot={BREACH_STATUS_STYLES[value].dot}
              count={inScope.filter((b) => b.status === value).length}
              selected={status === value}
              onSelect={() => setStatus(value)}
            />
          ))}
        </div>
        <Select aria-label="Severity" value={severity} options={SEVERITY_OPTIONS} onChange={setSeverity} className="w-33" />
      </div>

      {visible.length ? (
        <ul className="space-y-3">
          {visible.map((breach) => (
            <BreachCard
              key={breach.id}
              breach={breach}
              expanded={expandedIds.includes(breach.id)}
              highlighted={focus?.id === breach.id}
              onToggle={() => toggle(breach.id)}
            />
          ))}
        </ul>
      ) : (
        <Card>
          <EmptyState
            icon={ShieldCheck}
            title={breaches.length ? 'No breaches match' : 'No breaches found'}
            action={breaches.length > 0 && <Button onClick={resetFilters}>Clear filters</Button>}
          >
            {breaches.length ? 'Try another status or severity.' : 'Run a scan to check your profile again.'}
          </EmptyState>
        </Card>
      )}
    </View>
  );
}
