import { AppWindow, ChevronDown, ExternalLink, EyeOff, Info, ScanEye, ShieldOff, TriangleAlert, Zap } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { asksForSensitiveInfo } from '../../../core/exposure';
import type { BrokerStatus, DataBroker, QuickLookupResult, RemovalTier } from '../../../shared/types';
import { useApp, useLiveQuery } from '../../context/AppContext';
import { BUSY, useActions } from '../../context/useActions';
import { api } from '../../lib/api';
import { cx } from '../../lib/cx';
import { plural } from '../../lib/format';
import { LOOKUP_INFO } from '../../lib/identifiers';
import { PrivateInfoGuidance } from '../brokers/PrivateInfoGuidance';
import { BrokerStatusBadge, TierBadge } from '../ui/Badges';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';
import { Monogram } from '../ui/Monogram';

const isRemovable = (b: DataBroker) => b.status === 'exposed' || b.status === 'relisted';
const NO_LISTING: BrokerStatus[] = ['clear', 'unscanned', 'removed', 'defunct'];
const hasNoListing = (b: DataBroker) => NO_LISTING.includes(b.status);

/** What a broker asks for, with sensitive items marked. */
export function RequiredInfoTags({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-wrap gap-1">
      {items.map((item) => (
        <li
          key={item}
          className={cx(
            'rounded-md px-1.5 py-0.5 text-[11px] ring-1 ring-inset',
            asksForSensitiveInfo([item]) ? 'bg-warn/10 font-medium text-warn ring-warn/25' : 'bg-white/5 text-muted ring-transparent',
          )}
        >
          {item}
        </li>
      ))}
    </ul>
  );
}

function BrokerItem({ broker, lookupUrl }: { broker: DataBroker; lookupUrl: string }) {
  const { inspectBroker, isBusy } = useApp();
  const { requestRemoval, skipBroker, openUrl, openGuided } = useActions();
  const busy = isBusy(BUSY.broker(broker.id));
  const isPrivate = broker.removalTier === 'sensitive';
  const canSkip = isRemovable(broker) || broker.status === 'action_required';

  return (
    <li className="border-t border-line px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Monogram name={broker.name} />
        <div className="min-w-32 flex-1">
          <div className="flex items-center gap-2">
            <p className="truncate font-medium">{broker.name}</p>
            <BrokerStatusBadge status={broker.status} />
          </div>
          <p className="truncate text-xs text-faint">{broker.domain}</p>
        </div>
        <div className="flex gap-1.5">
          <Button size="sm" variant="ghost" title={lookupUrl} onClick={() => void openUrl(lookupUrl)}>
            Live Site
            <ExternalLink className="size-3" aria-hidden />
          </Button>
          <Button
            size="sm"
            icon={AppWindow}
            title="Opens the opt-out page in the built-in browser, where you can also check this search"
            onClick={() => void openGuided(broker, lookupUrl)}
          >
            Guided Opt-Out
          </Button>
          {isPrivate ? (
            <>
              {canSkip && (
                <Button size="sm" icon={EyeOff} busy={busy} onClick={() => void skipBroker(broker)}>
                  Skip (Don’t Share)
                </Button>
              )}
              <Button size="sm" variant={canSkip ? 'warn' : 'secondary'} icon={ScanEye} onClick={() => inspectBroker(broker.id)}>
                Inspect & Decide
              </Button>
            </>
          ) : (
            <>
              <Button size="sm" icon={ScanEye} onClick={() => inspectBroker(broker.id)}>
                Inspect
              </Button>
              {isRemovable(broker) && (
                <Button size="sm" variant="primary" icon={ShieldOff} busy={busy} onClick={() => void requestRemoval(broker)}>
                  Request Removal
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      {isPrivate && (
        <div className="mt-2.5 space-y-2 pl-11">
          <div className="flex items-baseline gap-2">
            <span className="shrink-0 text-[11px] text-faint">Asks for</span>
            <RequiredInfoTags items={broker.requiredInfoToRemove} />
          </div>
          {broker.asksMoreThanExposed && (
            <p className="flex items-start gap-1.5 text-xs font-semibold text-warn">
              <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
              Asks for more sensitive information than its listing exposes
            </p>
          )}
          <p className="line-clamp-2 text-xs leading-relaxed text-muted" title={broker.sharingRiskNote}>
            {broker.sharingRiskNote}
          </p>
        </div>
      )}
    </li>
  );
}

function Section({
  tier,
  title,
  description,
  brokers,
  links,
  action,
}: {
  tier: RemovalTier;
  title: string;
  description: string;
  brokers: DataBroker[];
  links: QuickLookupResult['links'];
  action?: ReactNode;
}) {
  const [isExpanded, setIsExpanded] = useState(false);
  const open = brokers.filter((b) => !hasNoListing(b));
  // With nothing open there is no reason to hide the rest.
  const isCollapsible = open.length > 0 && open.length < brokers.length;
  const shown = isCollapsible && !isExpanded ? open : brokers;
  const hiddenCount = brokers.length - open.length;

  return (
    <Card className={cx('overflow-clip p-0!', tier === 'basic' ? 'border-protected/20' : 'border-warn/25')}>
      <header
        className={cx(
          'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3.5',
          tier === 'basic' ? 'bg-protected/5' : 'bg-warn/5',
        )}
      >
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold">{title}</h2>
            <TierBadge tier={tier} short />
            <span className="text-xs text-faint tabular-nums">{plural(brokers.length, 'broker')}</span>
          </div>
          <p className="mt-0.5 text-xs text-faint">{description}</p>
        </div>
        {action}
        {tier === 'sensitive' && (
          <div className="basis-full">
            <PrivateInfoGuidance variant="broker" compact />
          </div>
        )}
      </header>
      {shown.length ? (
        <ul>
          {shown.map((broker) => (
            <BrokerItem key={broker.id} broker={broker} lookupUrl={links[broker.id]!.lookupUrl} />
          ))}
        </ul>
      ) : (
        <p className="border-t border-line px-4 py-6 text-center text-xs text-faint">No broker of this kind indexes it.</p>
      )}
      {isCollapsible && (
        <button
          type="button"
          aria-expanded={isExpanded}
          onClick={() => setIsExpanded((value) => !value)}
          className="flex h-10 w-full items-center justify-center gap-1.5 border-t border-line text-xs font-medium text-muted transition-colors hover:bg-hover hover:text-ink"
        >
          {isExpanded ? 'Hide' : 'Show'} {hiddenCount} without an open listing
          <ChevronDown className={cx('size-3.5 transition-transform', isExpanded && 'rotate-180')} aria-hidden />
        </button>
      )}
    </Card>
  );
}

/** The matching brokers in two groups. Statuses are live, so that actions show at once. */
export function LookupResults({ result }: { result: QuickLookupResult }) {
  const { isBusy } = useApp();
  const { bulkRemove } = useActions();
  const { data: current } = useLiveQuery(() => api.listBrokers());
  const live = new Map(current?.map((b) => [b.id, b]));
  const update = (brokers: DataBroker[]) => brokers.map((b) => live.get(b.id) ?? b);
  const basic = update(result.basicBrokers);
  const sensitive = update(result.sensitiveBrokers);
  const basicRemovable = basic.filter(isRemovable);
  const removableIds = [...basicRemovable, ...sensitive.filter(isRemovable)].map((b) => b.id);
  const { noun } = LOOKUP_INFO[result.kind];

  return (
    <div className="space-y-4">
      <div role="status" className="flex items-start gap-2.5 rounded-xl bg-white/3 px-4 py-3 text-xs leading-relaxed text-muted ring-1 ring-line ring-inset">
        <Info className="mt-0.5 size-4 shrink-0 text-accent-soft" aria-hidden />
        <p>
          <span className="font-semibold text-ink">
            {plural(result.totalMatched, 'broker')} can be searched by {noun}
          </span>{' '}
          <span className="select-text">({result.value})</span>.{' '}
          {result.savedToProfile
            ? 'It is on your Protected Profile. No site has been checked for it yet: run an exposure scan to do that. '
            : 'It was not saved, and the statuses below are those of your Protected Profile. '}
          “Guided Opt-Out” opens the broker’s opt-out page in the built-in browser, where you can switch to its search
          page and mark what you find. “Live Site” opens the search in your default browser. Where the site allows it,
          the search link includes the {noun}, so the site will see it.
        </p>
      </div>
      <Section
        tier="basic"
        title="Basic Info Only"
        description="Safe routine removals: public details and an inbox are enough."
        brokers={basic}
        links={result.links}
        action={
          <Button
            variant="primary"
            icon={Zap}
            disabled={!basicRemovable.length}
            busy={isBusy(BUSY.bulk)}
            onClick={() => void bulkRemove({ brokerIds: removableIds })}
          >
            Remove All Basic Exposed ({basicRemovable.length})
          </Button>
        }
      />
      <Section
        tier="sensitive"
        title="Requires Private Info — Review Before Sharing"
        description="Never included in a bulk removal. Decide for each one."
        brokers={sensitive}
        links={result.links}
      />
    </div>
  );
}
