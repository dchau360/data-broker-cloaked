import { CalendarDays, PhoneCall, PhoneOff, ShieldQuestionMark, Smartphone } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import {
  type CallGuardOverview,
  type CallGuardSettings,
  SPAM_CATEGORIES,
  type SpamCategory,
  type SpamEvent,
} from '../../shared/types';
import { GuardSettingsList } from '../components/guard/GuardSettings';
import { NumberRules } from '../components/guard/NumberRules';
import { ALL_EVENTS, type LogFilter, SpamLog } from '../components/guard/SpamLog';
import { SpamSimulator } from '../components/guard/SpamSimulator';
import { Button } from '../components/ui/Button';
import { Card, CardHeader, LoadState } from '../components/ui/Card';
import { Field, SegmentedControl, TextArea } from '../components/ui/Fields';
import { StatRow } from '../components/ui/StatTile';
import { View } from '../components/ui/View';
import { useApp, useLiveQuery } from '../context/AppContext';
import { api } from '../lib/api';
import { SPAM_CATEGORY_STYLES } from '../lib/format';
import { useDraft, useScrollTo } from '../lib/hooks';

function CompanionNote() {
  return (
    <aside
      aria-label="About Call & Text Guard on desktop"
      className="flex items-start gap-3 rounded-xl border border-line bg-card px-4 py-3"
    >
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-accent/12 text-accent-soft">
        <Smartphone className="size-3.5" aria-hidden />
      </span>
      <div className="min-w-0 text-xs leading-relaxed">
        <p className="text-[13px] font-medium">Companion configuration for mobile</p>
        <p className="mt-0.5 text-muted">
          Set the screening policies and number rules for a future mobile companion app, and test them here with
          simulated calls and texts. macOS apps cannot intercept cellular calls or SMS, so nothing on your phone is
          screened yet.
        </p>
      </div>
    </aside>
  );
}

function KpiRow({ stats }: { stats: CallGuardOverview['stats'] }) {
  return (
    <StatRow
      stats={[
        {
          label: 'Total Blocked',
          value: stats.blockedTotal,
          hint: 'Calls and texts stopped',
          icon: PhoneOff,
          tone: 'bg-danger/12 text-danger',
        },
        {
          label: 'Last 7 Days',
          value: stats.blockedLast7Days,
          hint: 'Blocked in the past week',
          icon: CalendarDays,
          tone: 'bg-accent/12 text-accent-soft',
        },
        {
          label: 'Screened',
          value: stats.screenedTotal,
          hint: 'Met by your greeting',
          icon: ShieldQuestionMark,
          tone: 'bg-warn/12 text-warn',
        },
        {
          label: 'Allowed',
          value: stats.allowedTotal,
          hint: 'Let through to you',
          icon: PhoneCall,
          tone: 'bg-protected/12 text-protected',
        },
      ]}
    />
  );
}

const BREAKDOWN_CATEGORIES = SPAM_CATEGORIES.filter((category) => category !== 'legitimate');

function CategoryBreakdown({ counts }: { counts: CallGuardOverview['stats']['byCategory'] }) {
  const countOf = (category: SpamCategory) => counts.find((entry) => entry.category === category)?.count ?? 0;
  const max = Math.max(1, ...BREAKDOWN_CATEGORIES.map(countOf));
  return (
    <Card className="py-4">
      <h2 className="mb-3 text-xs font-medium text-muted">Spam by category</h2>
      <dl className="grid grid-cols-3 gap-x-6 gap-y-3 xl:grid-cols-6">
        {BREAKDOWN_CATEGORIES.map((category) => (
          <div key={category}>
            <div className="flex items-baseline justify-between text-xs">
              <dt className="text-muted">{SPAM_CATEGORY_STYLES[category].label}</dt>
              <dd className="font-semibold tabular-nums">{countOf(category)}</dd>
            </div>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/8" aria-hidden>
              <div
                className="h-full rounded-full bg-accent transition-[width] duration-300"
                style={{ width: `${(100 * countOf(category)) / max}%` }}
              />
            </div>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function GreetingForm({ settings }: { settings: CallGuardSettings }) {
  const { isBusy, runAction, pushToast } = useApp();
  const { values, changes, isDirty, edit, commit } = useDraft({ screeningGreeting: settings.screeningGreeting });
  const save = (event: FormEvent) => {
    event.preventDefault();
    void runAction('guard-greeting', async () => {
      const { screeningGreeting } = await api.updateCallGuardSettings(changes);
      commit({ screeningGreeting });
      pushToast({ tone: 'success', title: 'Screening greeting saved' });
    });
  };
  return (
    <form onSubmit={save} className="mt-3 border-t border-line pt-4">
      <Field label="Screening greeting">
        <TextArea
          rows={2}
          required
          maxLength={500}
          value={values.screeningGreeting}
          onChange={(event) => edit({ screeningGreeting: event.target.value })}
        />
      </Field>
      <div className="mt-2 flex items-center justify-between gap-3">
        <p className="text-[11px] text-faint">What unknown callers hear before they reach you.</p>
        <Button
          type="submit"
          size="sm"
          disabled={!isDirty || !values.screeningGreeting.trim()}
          busy={isBusy('guard-greeting')}
        >
          Save greeting
        </Button>
      </div>
    </form>
  );
}

/** Highlights the call or text `focusId`. Mount with a new key to focus another one. */
export function CallGuardView({ focusId }: { focusId?: string }) {
  const { data, error, retry } = useLiveQuery(() => api.getCallGuardOverview());
  const [tab, setTab] = useState<'log' | 'rules'>('log');
  const [filter, setFilter] = useState<LogFilter>(ALL_EVENTS);
  const [highlightedId, setHighlightedId] = useState(focusId);
  const [target] = useState(focusId ? { id: focusId } : undefined);
  useScrollTo(target, data !== undefined);

  if (!data) {
    return (
      <View>
        <LoadState error={error} onRetry={retry} />
      </View>
    );
  }

  const showEvent = (event: SpamEvent) => {
    setTab('log');
    setHighlightedId(event.id);
    // Filters that would hide the new event give way to it.
    setFilter((current) => ({
      kind: current.kind === event.kind ? current.kind : 'all',
      action: current.action === event.action ? current.action : 'all',
    }));
  };

  return (
    <View>
      <CompanionNote />
      <KpiRow stats={data.stats} />
      <CategoryBreakdown counts={data.stats.byCategory} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Protection settings" />
          <GuardSettingsList settings={data.settings} />
          <GreetingForm settings={data.settings} />
        </Card>
        <SpamSimulator onEvent={showEvent} />
      </div>
      <Card className="overflow-clip px-0 pb-0">
        <div className="mb-3 flex items-center justify-between gap-3 px-5">
          <h2 className="text-sm font-semibold">{tab === 'log' ? 'Call & SMS activity' : 'Blocklist & allowlist'}</h2>
          <SegmentedControl
            label="Section"
            value={tab}
            options={[
              { value: 'log', label: 'Activity log' },
              { value: 'rules', label: `Number rules (${data.rules.length})` },
            ]}
            onChange={setTab}
          />
        </div>
        {tab === 'log' ? (
          <SpamLog events={data.recentEvents} filter={filter} onFilter={setFilter} highlightedId={highlightedId} />
        ) : (
          <NumberRules rules={data.rules} />
        )}
      </Card>
    </View>
  );
}
