import { MessageSquare, Phone, SearchX } from 'lucide-react';
import type { SpamAction, SpamEvent, SpamKind } from '../../../shared/types';
import { cx } from '../../lib/cx';
import { SPAM_ACTION_STYLES } from '../../lib/format';
import { SpamActionBadge, SpamCategoryBadge } from '../ui/Badges';
import { Button } from '../ui/Button';
import { EmptyState } from '../ui/Card';
import { SegmentedControl } from '../ui/Fields';
import { FilterTab } from '../ui/FilterTab';
import { TimeAgo } from '../ui/TimeAgo';

export interface LogFilter {
  kind: SpamKind | 'all';
  action: SpamAction | 'all';
}
export const ALL_EVENTS: LogFilter = { kind: 'all', action: 'all' };

const KIND_OPTIONS = [
  { value: 'all' as const, label: 'All' },
  { value: 'call' as const, label: 'Calls' },
  { value: 'sms' as const, label: 'SMS' },
];
const ACTIONS: SpamAction[] = ['blocked', 'screened', 'allowed'];

function riskBar(score: number): string {
  if (score >= 80) return 'bg-danger';
  if (score >= 60) return 'bg-warn';
  return score >= 40 ? 'bg-progress' : 'bg-protected';
}

function EventRow({ event, highlighted }: { event: SpamEvent; highlighted: boolean }) {
  const Icon = event.kind === 'call' ? Phone : MessageSquare;
  return (
    <li
      id={event.id}
      aria-current={highlighted || undefined}
      className={cx(
        'flex gap-3 border-t border-line px-5 py-3.5 first:border-t-0',
        highlighted && 'bg-accent/10 ring-1 ring-accent/50 ring-inset',
      )}
    >
      <span
        role="img"
        aria-label={event.kind === 'call' ? 'Call' : 'SMS'}
        className="grid size-8 shrink-0 place-items-center rounded-lg bg-white/5 text-muted ring-1 ring-line ring-inset"
      >
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{event.callerLabel}</p>
            <p className="text-xs text-faint tabular-nums">
              {event.fromNumber} · <TimeAgo iso={event.createdAt} />
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            <SpamCategoryBadge category={event.category} />
            <span className="flex w-24 items-center gap-2" title={`Risk score ${event.riskScore} of 100`}>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/8" aria-hidden>
                <span className={cx('block h-full rounded-full', riskBar(event.riskScore))} style={{ width: `${event.riskScore}%` }} />
              </span>
              <span className="w-5 text-right text-xs font-medium tabular-nums">
                <span className="sr-only">Risk score </span>
                {event.riskScore}
              </span>
            </span>
            <span className="flex w-20 justify-end">
              <SpamActionBadge action={event.action} />
            </span>
          </div>
        </div>
        <p className="mt-1.5 leading-relaxed break-words text-muted select-text">“{event.content}”</p>
        <p className="mt-1 text-xs text-faint">{event.reason}</p>
      </div>
    </li>
  );
}

export function SpamLog({
  events,
  filter,
  onFilter,
  highlightedId,
}: {
  events: SpamEvent[];
  filter: LogFilter;
  onFilter(filter: LogFilter): void;
  highlightedId?: string;
}) {
  const inScope = filter.kind === 'all' ? events : events.filter((e) => e.kind === filter.kind);
  const visible = filter.action === 'all' ? inScope : inScope.filter((e) => e.action === filter.action);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 pb-3">
        <div className="flex gap-0.5" role="group" aria-label="Action">
          <FilterTab
            label="All actions"
            count={inScope.length}
            selected={filter.action === 'all'}
            onSelect={() => onFilter({ ...filter, action: 'all' })}
          />
          {ACTIONS.map((action) => (
            <FilterTab
              key={action}
              label={SPAM_ACTION_STYLES[action].label}
              dot={SPAM_ACTION_STYLES[action].dot}
              count={inScope.filter((e) => e.action === action).length}
              selected={filter.action === action}
              onSelect={() => onFilter({ ...filter, action })}
            />
          ))}
        </div>
        <SegmentedControl label="Kind" value={filter.kind} options={KIND_OPTIONS} onChange={(kind) => onFilter({ ...filter, kind })} />
      </div>
      {visible.length ? (
        <ul>
          {visible.map((event) => (
            <EventRow key={event.id} event={event} highlighted={event.id === highlightedId} />
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={SearchX}
          title={events.length ? 'No calls or texts match' : 'No calls or texts yet'}
          action={events.length > 0 && <Button onClick={() => onFilter(ALL_EVENTS)}>Clear filters</Button>}
        />
      )}
    </>
  );
}
