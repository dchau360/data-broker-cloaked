import { FileDown, Fingerprint, FlaskConical, type LucideIcon, Radar, Search, Zap } from 'lucide-react';
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useApp, useLiveQuery } from '../context/AppContext';
import { useActions } from '../context/useActions';
import { api } from '../lib/api';
import { cx } from '../lib/cx';
import { ALIAS_STATUS_STYLES, CATEGORY_LABELS } from '../lib/format';
import { NAV_ITEMS } from '../lib/navigation';
import { Badge, BrokerStatusBadge } from './ui/Badges';
import { Modal } from './ui/Modal';
import { Monogram } from './ui/Monogram';

interface Result {
  id: string;
  title: string;
  subtitle?: string;
  /** Extra text to match besides the title and subtitle. */
  keywords?: string;
  leading: ReactNode;
  trailing?: ReactNode;
  run(): void;
}

const MAX_PER_GROUP = 25;

/** Title prefix, then word start, then anywhere; -1 when `item` does not match. */
function rank(item: Result, needle: string): number {
  const title = item.title.toLowerCase();
  if (title.startsWith(needle)) return 0;
  if (title.includes(` ${needle}`)) return 1;
  return `${title} ${item.subtitle ?? ''} ${item.keywords ?? ''}`.toLowerCase().includes(needle) ? 2 : -1;
}

function search(items: Result[], query: string): Result[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return items;
  return items
    .map((item) => ({ item, rank: rank(item, needle) }))
    .filter((match) => match.rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .map((match) => match.item)
    .slice(0, MAX_PER_GROUP);
}

const ResultIcon = ({ icon: Icon }: { icon: LucideIcon }) => (
  <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent/12 text-accent-soft">
    <Icon className="size-4" aria-hidden />
  </span>
);

function Palette() {
  const { navigate, inspectBroker, setQuickSearchOpen, startScan } = useApp();
  const { bulkRemove, simulateResponses, exportReport } = useActions();
  const { data: brokers = [] } = useLiveQuery(() => api.listBrokers());
  const { data: aliases = [] } = useLiveQuery(() => api.listAliases());
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const actions: Result[] = [
    {
      id: 'scan',
      title: 'Run Exposure Scan',
      subtitle: 'Check every broker for your profile',
      leading: <ResultIcon icon={Radar} />,
      run: startScan,
    },
    {
      id: 'bulk',
      title: 'Remove Basic Exposed',
      subtitle: 'Queue a removal for every exposed broker that needs no private info',
      leading: <ResultIcon icon={Zap} />,
      run: () => void bulkRemove(),
    },
    {
      id: 'simulate',
      title: 'Simulate Broker Responses',
      subtitle: 'Advance pending requests as if brokers had replied',
      leading: <ResultIcon icon={FlaskConical} />,
      run: () => void simulateResponses(),
    },
    {
      id: 'export',
      title: 'Export Compliance Report',
      subtitle: 'Save an HTML report of your privacy status',
      leading: <ResultIcon icon={FileDown} />,
      run: () => void exportReport(),
    },
  ];
  const pages = NAV_ITEMS.map(
    (item): Result => ({
      id: item.route,
      title: item.title ?? item.label,
      keywords: item.route,
      leading: <ResultIcon icon={item.icon} />,
      run: () => navigate(item.route),
    }),
  );
  const brokerResults = brokers.map(
    (broker): Result => ({
      id: broker.id,
      title: broker.name,
      subtitle: `${broker.domain} · ${CATEGORY_LABELS[broker.category]}`,
      leading: <Monogram name={broker.name} />,
      trailing: <BrokerStatusBadge status={broker.status} />,
      run: () => inspectBroker(broker.id),
    }),
  );
  const aliasResults = aliases.map(
    (alias): Result => ({
      id: alias.id,
      title: alias.label,
      subtitle: alias.email,
      keywords: `${alias.website ?? ''} ${alias.username}`,
      leading: <ResultIcon icon={Fingerprint} />,
      trailing: (
        <Badge className={ALIAS_STATUS_STYLES[alias.status].badge}>{ALIAS_STATUS_STYLES[alias.status].label}</Badge>
      ),
      run: () => navigate('aliases', { entityId: alias.id }),
    }),
  );

  const hasQuery = query.trim() !== '';
  const groups = (
    hasQuery
      ? [
          { title: 'Data brokers', items: search(brokerResults, query) },
          { title: 'Aliases', items: search(aliasResults, query) },
          { title: 'Pages', items: search(pages, query) },
          { title: 'Quick actions', items: search(actions, query) },
        ]
      : [
          { title: 'Quick actions', items: actions },
          { title: 'Pages', items: pages },
          { title: 'Data brokers', items: brokerResults },
          { title: 'Aliases', items: aliasResults },
        ]
  ).filter((group) => group.items.length);
  const results = groups.flatMap((group) => group.items);
  const active = Math.min(activeIndex, results.length - 1);
  const optionId = (index: number) => `${listId}-${index}`;

  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, query]);

  const choose = (result: Result) => {
    setQuickSearchOpen(false);
    result.run();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing || !results.length) return;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActiveIndex((active + step + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(results[active]!);
    }
  };

  let index = -1;
  return (
    <>
      <div className="flex items-center gap-3 border-b border-line px-4">
        <Search className="size-4 text-faint" aria-hidden />
        <input
          data-autofocus
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-activedescendant={results.length ? optionId(active) : undefined}
          aria-label="Search brokers, aliases, pages and actions"
          placeholder="Search brokers, aliases, pages and actions"
          spellCheck={false}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setActiveIndex(0);
          }}
          onKeyDown={onKeyDown}
          className="h-13 flex-1 bg-transparent text-[15px] outline-none select-text placeholder:text-faint"
        />
      </div>
      <div ref={listRef} id={listId} role="listbox" aria-label="Results" className="max-h-[52vh] overflow-y-auto p-2">
        {groups.map((group) => (
          <div key={group.title} role="group" aria-label={group.title}>
            <p className="px-2.5 pt-2.5 pb-1 text-[11px] font-medium text-faint">{group.title}</p>
            {group.items.map((item) => {
              const itemIndex = ++index;
              return (
                <div
                  key={item.id}
                  id={optionId(itemIndex)}
                  role="option"
                  aria-selected={itemIndex === active}
                  onMouseMove={() => setActiveIndex(itemIndex)}
                  onClick={() => choose(item)}
                  className={cx(
                    'flex cursor-pointer items-center gap-3 rounded-lg px-2.5 py-1.5',
                    itemIndex === active && 'bg-white/8',
                  )}
                >
                  {item.leading}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[13px] font-medium">{item.title}</p>
                    {item.subtitle && <p className="truncate text-xs text-faint">{item.subtitle}</p>}
                  </div>
                  {item.trailing}
                </div>
              );
            })}
          </div>
        ))}
        {!results.length && (
          <p className="py-10 text-center text-xs text-faint">Nothing matches “{query.trim()}”</p>
        )}
      </div>
      <footer className="flex gap-4 border-t border-line px-4 py-2 text-[11px] text-faint">
        <span>↑↓ to move</span>
        <span>↵ to open</span>
        <span>esc to close</span>
      </footer>
    </>
  );
}

export function QuickSearchModal() {
  const { isQuickSearchOpen, setQuickSearchOpen } = useApp();
  return (
    <Modal open={isQuickSearchOpen} onClose={() => setQuickSearchOpen(false)} title="Quick search" bare className="max-w-2xl">
      <Palette />
    </Modal>
  );
}
