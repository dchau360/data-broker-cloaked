import { Bot, FlaskConical, PhoneOff, RotateCcw, UserRound } from 'lucide-react';
import { useState } from 'react';
import { GuardSettingsList } from '../components/guard/GuardSettings';
import { ExportButtons } from '../components/ReportExport';
import { MonitoringSettingsCard } from '../components/settings/MonitoringSettingsCard';
import { RegistryCard } from '../components/settings/RegistryCard';
import { SafetySettingsCard } from '../components/settings/SafetySettingsCard';
import { SmtpSettingsCard } from '../components/settings/SmtpSettingsCard';
import { Button } from '../components/ui/Button';
import { Card, CardHeader, LoadState } from '../components/ui/Card';
import { CopyButton } from '../components/ui/CopyButton';
import { SettingRow } from '../components/ui/SettingRow';
import { View } from '../components/ui/View';
import { useApp, useLiveQuery } from '../context/AppContext';
import { BUSY, useActions } from '../context/useActions';
import { api } from '../lib/api';
import { useScrollTo } from '../lib/hooks';

function DatabaseCard({ dbPath }: { dbPath: string }) {
  const { navigate } = useApp();
  return (
    <Card>
      <CardHeader title="Local database & privacy" />
      <div className="flex items-center gap-2 rounded-lg bg-app/70 py-1.5 pr-1.5 pl-3.5 ring-1 ring-line ring-inset">
        <span className="min-w-0 flex-1 font-mono text-[11px] break-all text-muted select-text">{dbPath}</span>
        <CopyButton label="Copy path" text={dbPath} />
      </div>
      <ul className="mt-4 grid gap-x-8 gap-y-3 text-xs leading-relaxed text-muted lg:grid-cols-3">
        <li>
          <p className="text-[13px] font-medium text-ink">Stays on this device</p>
          Everything lives in this one SQLite file (WAL mode). There is no account and no cloud sync.
        </li>
        <li>
          <p className="text-[13px] font-medium text-ink">Shared only with your assistant</p>
          The MCP server you connect opens the same file, so its changes appear here live.
        </li>
        <li>
          <p className="text-[13px] font-medium text-ink">Scans contact broker sites</p>
          A scan searches the live sites for a detail from your profile, so those sites see it. Broker responses are
          simulated, and a queued removal is only a local record.
        </li>
      </ul>
      <ul className="mt-5 border-t border-line pt-4">
        <SettingRow
          title="Export your data"
          description="A full report with your profile, removals, breaches and aliases, without passwords"
          control={
            <div className="flex shrink-0 gap-2">
              <ExportButtons />
            </div>
          }
        />
        <SettingRow
          title="Protected profile"
          description="The personal details that scans look for"
          control={
            <Button icon={UserRound} onClick={() => navigate('profile')}>
              Open Protected Profile
            </Button>
          }
        />
        <SettingRow
          title="AI assistant"
          description="Connect Muse or another MCP client"
          control={
            <Button icon={Bot} onClick={() => navigate('mcp')}>
              Open MCP Setup
            </Button>
          }
        />
      </ul>
    </Card>
  );
}

function WorkspaceCard() {
  const { overview, isBusy } = useApp();
  const { startFresh, loadDemo } = useActions();
  const [confirming, setConfirming] = useState<'reset' | 'demo'>();
  const busy = isBusy(BUSY.workspace);
  const isDemo = overview?.isDemoMode ?? false;
  const current = isDemo ? 'the sample data' : 'your profile, removals, aliases with their passwords, and breaches';

  const actions = [
    {
      id: 'reset' as const,
      title: 'Reset & Start Fresh',
      description: `Erases ${current}, then opens the setup screen`,
      icon: RotateCcw,
      confirm: 'Erase & Start Fresh',
      run: startFresh,
    },
    {
      id: 'demo' as const,
      title: 'Load Sample Demo Data',
      description: `Replaces ${current} with a fictional person, Alex Mercer`,
      icon: FlaskConical,
      confirm: 'Erase & Load Sample',
      run: loadDemo,
    },
  ];
  return (
    <Card>
      <CardHeader
        title="Workspace & demo data"
        subtitle={isDemo ? 'You are viewing the sample data' : 'Both options replace everything in the local database'}
      />
      <ul>
        {actions.map(({ id, title, description, icon, confirm, run }) => (
          <SettingRow
            key={id}
            title={title}
            description={confirming === id ? 'This cannot be undone. Export a report first if you want to keep a record.' : description}
            control={
              confirming === id ? (
                <div className="flex shrink-0 gap-2" role="group" aria-label={`Confirm: ${title}`}>
                  <Button variant="ghost" disabled={busy} onClick={() => setConfirming(undefined)}>
                    Cancel
                  </Button>
                  <Button variant="danger" icon={icon} busy={busy} onClick={() => void run()}>
                    {confirm}
                  </Button>
                </div>
              ) : (
                <Button icon={icon} disabled={busy} onClick={() => setConfirming(id)}>
                  {title}
                </Button>
              )
            }
          />
        ))}
      </ul>
    </Card>
  );
}

/** Mount with a new key to bring another card into focus. */
export function SettingsView({ focusId }: { focusId?: string }) {
  const { navigate } = useApp();
  const monitoring = useLiveQuery(() => api.getMonitoringSettings());
  const guard = useLiveQuery(() => api.getCallGuardOverview());
  const setup = useLiveQuery(() => api.getMcpSetupInfo());
  const smtp = useLiveQuery(() => api.getSmtpSettings());
  const registry = useLiveQuery(() => api.getRegistrySyncStatus());
  const safety = useLiveQuery(() => api.getSafetySettings());
  const [focus] = useState(focusId ? { id: focusId } : undefined);
  const isReady = Boolean(monitoring.data && guard.data && setup.data && smtp.data && registry.data && safety.data);
  useScrollTo(focus, isReady);

  if (!monitoring.data || !guard.data || !setup.data || !smtp.data || !registry.data || !safety.data) {
    const failed = [monitoring, guard, setup, smtp, registry, safety].find((query) => query.error && !query.data);
    return (
      <View>
        <LoadState error={failed?.error} onRetry={() => failed?.retry()} />
      </View>
    );
  }
  return (
    <View>
      <SafetySettingsCard settings={safety.data} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <MonitoringSettingsCard title="Monitoring & alerts" settings={monitoring.data} />
        <Card>
          <CardHeader
            title="Call & Text Guard defaults"
            subtitle="Policies for the future mobile companion app. On desktop they apply to simulated calls and texts only."
            action={
              <Button size="sm" variant="ghost" icon={PhoneOff} onClick={() => navigate('call-guard')}>
                All settings
              </Button>
            }
          />
          <GuardSettingsList
            settings={guard.data.settings}
            only={['callScreeningEnabled', 'textFilterEnabled', 'blockPhishingLinks']}
          />
        </Card>
      </div>
      <SmtpSettingsCard settings={smtp.data} />
      <RegistryCard status={registry.data} />
      <DatabaseCard dbPath={setup.data.dbPath} />
      <WorkspaceCard />
    </View>
  );
}
