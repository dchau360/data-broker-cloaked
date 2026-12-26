import { BellOff, Fingerprint, Forward, Mail, MessageSquare, Plus, SearchX, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { ALIAS_CATEGORIES, ALIAS_STATUSES, type AliasCategory, type AliasStatus, type CloakedAlias } from '../../shared/types';
import { AliasDrawer } from '../components/aliases/AliasDrawer';
import { CreateAliasModal } from '../components/aliases/CreateAliasModal';
import { AliasStatusBadge } from '../components/ui/Badges';
import { Button } from '../components/ui/Button';
import { EmptyState, LoadState } from '../components/ui/Card';
import { CopyButton } from '../components/ui/CopyButton';
import { SearchInput, Select } from '../components/ui/Fields';
import { FilterTab } from '../components/ui/FilterTab';
import { Monogram } from '../components/ui/Monogram';
import { StatRow } from '../components/ui/StatTile';
import { TimeAgo } from '../components/ui/TimeAgo';
import { View } from '../components/ui/View';
import { useLiveQuery } from '../context/AppContext';
import { api } from '../lib/api';
import { cx } from '../lib/cx';
import { ALIAS_CATEGORY_LABELS, ALIAS_STATUS_STYLES, plural } from '../lib/format';

const CATEGORY_OPTIONS = [
  { value: 'all' as const, label: 'All categories' },
  ...ALIAS_CATEGORIES.map((value) => ({ value, label: ALIAS_CATEGORY_LABELS[value] })),
];

const digits = (text: string) => text.replace(/\D/g, '');

function matches(alias: CloakedAlias, search: string): boolean {
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  if ([alias.label, alias.email, alias.phone, alias.username, alias.website].some((t) => t?.toLowerCase().includes(needle))) {
    return true;
  }
  // Finds "4155550112" as well as "+1 (415) 555-0112".
  return /^[+\d\s().-]+$/.test(needle) && digits(needle) !== '' && digits(alias.phone).includes(digits(needle));
}

function KpiRow({ aliases }: { aliases: CloakedAlias[] }) {
  const count = (status: AliasStatus) => aliases.filter((a) => a.status === status).length;
  const sum = (key: 'forwardedCount' | 'blockedCount') => aliases.reduce((total, a) => total + a[key], 0);
  return (
    <StatRow
      stats={[
        {
          label: 'Active Aliases',
          value: count('active'),
          hint: `${plural(aliases.length, 'alias', 'aliases')} in total`,
          icon: Fingerprint,
          tone: 'bg-accent/12 text-accent-soft',
        },
        {
          label: 'Muted / Burned',
          value: count('muted') + count('burned'),
          hint: `${count('muted')} muted, ${count('burned')} burned`,
          icon: BellOff,
          tone: 'bg-warn/12 text-warn',
        },
        {
          label: 'Total Forwarded',
          value: sum('forwardedCount'),
          hint: 'Messages passed on to you',
          icon: Forward,
          tone: 'bg-progress/12 text-progress',
        },
        {
          label: 'Total Blocked',
          value: sum('blockedCount'),
          hint: 'Trackers and spam',
          icon: ShieldCheck,
          tone: 'bg-protected/12 text-protected',
        },
      ]}
    />
  );
}

function ForwardingIcons({ alias }: { alias: CloakedAlias }) {
  const isActive = alias.status === 'active';
  return (
    <span className="flex gap-1.5">
      {[
        { icon: Mail, name: 'Email', isOn: isActive && alias.forwardEmail },
        { icon: MessageSquare, name: 'SMS', isOn: isActive && alias.forwardSms },
      ].map(({ icon: Icon, name, isOn }) => {
        const text = `${name} forwarding ${isOn ? 'on' : 'off'}`;
        return (
          <span key={name} role="img" aria-label={text} title={text} className={isOn ? 'text-protected' : 'text-faint/50'}>
            <Icon className="size-4" aria-hidden />
          </span>
        );
      })}
    </span>
  );
}

function AliasRow({ alias, selected, onSelect }: { alias: CloakedAlias; selected: boolean; onSelect(): void }) {
  return (
    <tr
      onClick={onSelect}
      className={cx('cursor-pointer border-t border-line transition-colors hover:bg-hover', selected && 'bg-hover')}
    >
      <td className="w-full max-w-0 py-2 pr-3 pl-4">
        <div className="flex items-center gap-2.5">
          <Monogram name={alias.label} />
          <div className="min-w-0">
            {/* The row is a shortcut for the mouse; this button serves the keyboard. It bubbles to the row. */}
            <button type="button" className="block max-w-full truncate font-medium hover:underline">
              {alias.label}
            </button>
            <span className="block truncate text-xs text-faint">
              {ALIAS_CATEGORY_LABELS[alias.category]}
              {alias.website && ` · ${alias.website}`}
            </span>
          </div>
        </div>
      </td>
      <td className="px-3">
        <div className="flex items-center gap-1">
          <div className="w-52 min-w-0 xl:w-64">
            <span className="block truncate text-xs" title={alias.email}>
              {alias.email}
            </span>
            <span className="block text-xs text-faint tabular-nums">{alias.phone}</span>
          </div>
          <span onClick={(event) => event.stopPropagation()}>
            <CopyButton iconOnly label={`Copy email of ${alias.label}`} text={alias.email} />
          </span>
        </div>
      </td>
      <td className="hidden px-3 xl:table-cell">
        <ForwardingIcons alias={alias} />
      </td>
      <td className="px-3 text-right text-xs whitespace-nowrap tabular-nums">
        <span className="block text-muted">{alias.forwardedCount.toLocaleString('en-US')} forwarded</span>
        <span className={cx('block', alias.blockedCount ? 'text-warn' : 'text-faint')}>
          {alias.blockedCount.toLocaleString('en-US')} blocked
        </span>
      </td>
      <td className="hidden px-3 text-xs whitespace-nowrap text-muted xl:table-cell">
        {alias.lastUsedAt ? <TimeAgo iso={alias.lastUsedAt} /> : 'Never'}
      </td>
      <td className="pr-4 pl-3">
        <AliasStatusBadge status={alias.status} />
      </td>
    </tr>
  );
}

/** Opens the alias `focusId`. Mount with a new key to focus another one. */
export function AliasesView({ focusId }: { focusId?: string }) {
  const { data: aliases, error, retry } = useLiveQuery(() => api.listAliases());
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<AliasStatus | 'all'>('all');
  const [category, setCategory] = useState<AliasCategory | 'all'>('all');
  const [selectedId, setSelectedId] = useState(focusId);
  const [isCreating, setIsCreating] = useState(false);

  if (!aliases) {
    return (
      <View>
        <LoadState error={error} onRetry={retry} />
      </View>
    );
  }

  // Everything but the status filter, so that each tab can show how many it would list.
  const inScope = aliases.filter((a) => (category === 'all' || a.category === category) && matches(a, search));
  const visible = status === 'all' ? inScope : inScope.filter((a) => a.status === status);
  const createButton = (
    <Button variant="primary" icon={Plus} onClick={() => setIsCreating(true)}>
      New Cloaked Identity
    </Button>
  );
  const resetFilters = () => {
    setSearch('');
    setStatus('all');
    setCategory('all');
  };

  return (
    <View>
      <KpiRow aliases={aliases} />

      <div className="flex flex-wrap items-center gap-2">
        <SearchInput
          value={search}
          onChange={setSearch}
          label="Search aliases"
          placeholder="Search by label, email, phone, username or website"
          className="min-w-48 flex-1"
        />
        {createButton}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-1 flex-wrap items-center gap-0.5" role="group" aria-label="Status">
          <FilterTab label="All" count={inScope.length} selected={status === 'all'} onSelect={() => setStatus('all')} />
          {ALIAS_STATUSES.map((value) => (
            <FilterTab
              key={value}
              label={ALIAS_STATUS_STYLES[value].label}
              dot={ALIAS_STATUS_STYLES[value].dot}
              count={inScope.filter((a) => a.status === value).length}
              selected={status === value}
              onSelect={() => setStatus(value)}
            />
          ))}
        </div>
        <Select aria-label="Category" value={category} options={CATEGORY_OPTIONS} onChange={setCategory} className="w-37" />
      </div>

      <div className="overflow-clip rounded-xl border border-line bg-card">
        {visible.length ? (
          <table className="w-full text-[13px]">
            <thead className="sticky top-0 z-10 bg-chrome text-left text-xs text-faint shadow-[0_1px_0_var(--color-line)]">
              <tr className="h-9">
                <th className="pr-3 pl-4 font-medium">Identity</th>
                <th className="px-3 font-medium">Email & phone</th>
                <th className="hidden px-3 font-medium xl:table-cell">Forwarding</th>
                <th className="px-3 text-right font-medium">Messages</th>
                <th className="hidden px-3 font-medium whitespace-nowrap xl:table-cell">Last used</th>
                <th className="pr-4 pl-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((alias) => (
                <AliasRow
                  key={alias.id}
                  alias={alias}
                  selected={alias.id === selectedId}
                  onSelect={() => setSelectedId(alias.id)}
                />
              ))}
            </tbody>
          </table>
        ) : aliases.length ? (
          <EmptyState icon={SearchX} title="No aliases match" action={<Button onClick={resetFilters}>Clear filters</Button>}>
            Try another status, category or search term.
          </EmptyState>
        ) : (
          <EmptyState icon={Fingerprint} title="No aliases yet" action={createButton}>
            Give each company its own email, phone number and login instead of your real ones.
          </EmptyState>
        )}
      </div>
      <p className="text-xs text-faint tabular-nums" role="status">
        Showing {visible.length} of {plural(aliases.length, 'alias', 'aliases')}
      </p>

      <AliasDrawer alias={aliases.find((a) => a.id === selectedId)} onClose={() => setSelectedId(undefined)} />
      <CreateAliasModal open={isCreating} onClose={() => setIsCreating(false)} onCreated={setSelectedId} />
    </View>
  );
}
