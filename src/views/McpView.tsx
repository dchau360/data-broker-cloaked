import { ChevronRight, CircleCheck, type LucideIcon, RefreshCw, TriangleAlert, Wrench } from 'lucide-react';
import type { ReactNode } from 'react';
import { MCP_RESOURCES, MCP_TOOL_GROUPS, type McpToolAccess } from '../../shared/mcp-tools';
import type { McpSetupInfo } from '../../shared/types';
import { Badge } from '../components/ui/Badges';
import { Card, CardHeader, LoadState } from '../components/ui/Card';
import { CopyButton } from '../components/ui/CopyButton';
import { TimeAgo } from '../components/ui/TimeAgo';
import { View } from '../components/ui/View';
import { useApp, useLiveQuery } from '../context/AppContext';
import { api } from '../lib/api';
import { cx } from '../lib/cx';
import { plural } from '../lib/format';

const BUILD_COMMAND = 'npm run build:mcp';

const ACCESS: Record<McpToolAccess, { label: string; badge: string }> = {
  read: { label: 'Reads', badge: 'bg-white/5 text-muted ring-white/10' },
  write: { label: 'Changes data', badge: 'bg-progress/10 text-progress ring-progress/25' },
  destructive: { label: 'Deletes', badge: 'bg-danger/10 text-danger ring-danger/30' },
};

const PROMPTS: { title: string; prompt: string }[] = [
  {
    title: 'Check where you stand',
    prompt: 'Give me an overview of my privacy score and tell me the three things that would raise it the most.',
  },
  {
    title: 'Scan and remove',
    prompt: 'Run an exposure scan, then request removal from every high-risk broker that lists my data.',
  },
  {
    title: 'Finish manual steps',
    prompt: 'Walk me through my Action Required brokers one at a time, and mark each as verified once I confirm it is done.',
  },
  {
    title: 'Create an identity',
    prompt: 'Create a new Cloaked alias for Netflix with email forwarding on and SMS forwarding off.',
  },
  {
    title: 'Clean up breaches',
    prompt: 'Audit my dark web breaches, starting with the critical ones, and help me work through their checklists.',
  },
  {
    title: 'Tighten the call guard',
    prompt: 'Set Call Guard to strict, block +1 888 555 *, and simulate a phishing text to check that it is stopped.',
  },
];

function StatusCard({
  icon: Icon,
  tone,
  label,
  value,
  children,
}: {
  icon: LucideIcon;
  tone: string;
  label: string;
  value: string;
  children: ReactNode;
}) {
  return (
    <Card className="p-4">
      <h2 className="flex items-center gap-2 text-xs font-medium text-muted">
        <span className={cx('grid size-7 place-items-center rounded-lg', tone)}>
          <Icon className="size-3.5" aria-hidden />
        </span>
        {label}
      </h2>
      <p className="mt-3 text-base font-semibold">{value}</p>
      <div className="mt-1 text-xs leading-relaxed text-faint">{children}</div>
    </Card>
  );
}

function StatusRow({ info }: { info: McpSetupInfo }) {
  const { lastExternalSyncAt } = useApp();
  return (
    <div className="grid grid-cols-3 gap-4">
      {info.isBuilt ? (
        <StatusCard icon={CircleCheck} tone="bg-protected/12 text-protected" label="MCP server" value="Ready">
          Your assistant starts it when needed, even while this app is closed.
        </StatusCard>
      ) : (
        <StatusCard icon={TriangleAlert} tone="bg-warn/12 text-warn" label="MCP server" value="Not built yet">
          <span className="flex flex-wrap items-center gap-2">
            Run <code className="font-mono text-warn select-text">{BUILD_COMMAND}</code>
            <CopyButton text={BUILD_COMMAND} />
          </span>
        </StatusCard>
      )}
      <StatusCard
        icon={Wrench}
        tone="bg-accent/12 text-accent-soft"
        label="Capabilities"
        value={`${plural(info.toolCount, 'tool')} + ${plural(MCP_RESOURCES.length, 'resource')}`}
      >
        Everything this app can do, available to your assistant.
      </StatusCard>
      <StatusCard icon={RefreshCw} tone="bg-progress/12 text-progress" label="Live desktop sync" value="Active">
        External writes sync in ~300ms.{' '}
        {lastExternalSyncAt ? (
          <>
            Last one <TimeAgo iso={new Date(lastExternalSyncAt).toISOString()} />.
          </>
        ) : (
          'None since the app was opened.'
        )}
      </StatusCard>
    </div>
  );
}

const Strong = ({ children }: { children: ReactNode }) => <strong className="font-medium text-ink">{children}</strong>;

const STEPS: { title: string; body: ReactNode }[] = [
  { title: 'Copy the configuration', body: 'It already contains the right paths for this computer.' },
  {
    title: 'Add it to your assistant',
    body: (
      <>
        In <Strong>Muse</Strong>, or any other client that runs stdio servers, paste it into the MCP server settings. In{' '}
        <Strong>Claude Desktop</Strong>, choose Settings, Developer, Edit Config. If there are servers already, add only
        the <code className="font-mono text-ink">cloaked</code> entry next to them.
      </>
    ),
  },
  {
    title: 'Restart it and ask',
    body: 'Try “What is my privacy score?” Changes your assistant makes show up here right away.',
  },
];

function SetupCard({ info }: { info: McpSetupInfo }) {
  const paths = [
    { label: 'Database', value: info.dbPath },
    { label: 'MCP server', value: info.mcpServerPath },
    { label: 'Node runtime', value: info.nodePath },
  ];
  return (
    <Card>
      <CardHeader title="Connect your assistant" subtitle="For Muse, Claude Desktop and any other stdio MCP client" />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <ol className="space-y-4">
          {STEPS.map(({ title, body }, index) => (
            <li key={title} className="flex gap-3">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-accent/15 text-xs font-semibold text-accent-soft tabular-nums">
                {index + 1}
              </span>
              <div>
                <p className="font-medium">{title}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted">{body}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="overflow-hidden rounded-lg bg-app/70 ring-1 ring-line ring-inset">
          <div className="flex items-center justify-between border-b border-line py-2 pr-2 pl-3.5">
            <span className="text-xs text-faint">mcpServers configuration</span>
            <CopyButton text={info.configJson} label="Copy config" />
          </div>
          <pre
            tabIndex={0}
            aria-label="mcpServers configuration"
            className="overflow-x-auto px-3.5 py-3 font-mono text-[11px] leading-relaxed text-muted select-text"
          >
            {info.configJson}
          </pre>
        </div>
      </div>
      <dl className="mt-5 border-t border-line pt-2">
        {paths.map(({ label, value }) => (
          <div key={label} className="flex items-center gap-3 py-1">
            <dt className="w-24 shrink-0 text-xs text-faint">{label}</dt>
            <dd className="flex min-w-0 flex-1 items-center gap-2">
              <span className="min-w-0 flex-1 font-mono text-[11px] break-all text-muted select-text">{value}</span>
              <CopyButton iconOnly label={`Copy ${label} path`} text={value} />
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}

function PromptsCard() {
  return (
    <Card>
      <CardHeader title="Things to ask" subtitle="Copy one into your assistant" />
      <ul>
        {PROMPTS.map(({ title, prompt }) => (
          <li key={title} className="flex items-start gap-3 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0">
            <div className="min-w-0 flex-1">
              <p className="font-medium">{title}</p>
              <p className="mt-0.5 text-xs leading-relaxed text-muted select-text">{prompt}</p>
            </div>
            <CopyButton iconOnly label={`Copy prompt: ${title}`} text={prompt} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ToolsCard() {
  return (
    <Card>
      <CardHeader title="Available tools" subtitle="Exactly what the MCP server registers" />
      <div className="space-y-2">
        {MCP_TOOL_GROUPS.map(({ title, tools }, index) => (
          <details key={title} open={index === 0} className="group rounded-lg bg-white/3 ring-1 ring-line ring-inset">
            <summary className="flex list-none items-center gap-2 px-3 py-2.5 text-[13px] font-medium">
              <ChevronRight className="size-3.5 text-faint transition-transform group-open:rotate-90" aria-hidden />
              <span className="flex-1">{title}</span>
              <span className="text-xs font-normal text-faint tabular-nums">{plural(tools.length, 'tool')}</span>
            </summary>
            <ul className="border-t border-line px-3">
              {tools.map(({ name, title: toolTitle, description, access }) => (
                <li key={name} className="border-t border-line py-2.5 first:border-t-0">
                  <div className="flex items-center justify-between gap-3">
                    <code title={toolTitle} className="min-w-0 truncate font-mono text-xs text-accent-soft select-text">
                      {name}
                    </code>
                    <Badge className={ACCESS[access].badge}>{ACCESS[access].label}</Badge>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-muted">{description}</p>
                </li>
              ))}
            </ul>
          </details>
        ))}
        <details className="group rounded-lg bg-white/3 ring-1 ring-line ring-inset">
          <summary className="flex list-none items-center gap-2 px-3 py-2.5 text-[13px] font-medium">
            <ChevronRight className="size-3.5 text-faint transition-transform group-open:rotate-90" aria-hidden />
            <span className="flex-1">Resources</span>
            <span className="text-xs font-normal text-faint tabular-nums">{plural(MCP_RESOURCES.length, 'resource')}</span>
          </summary>
          <ul className="border-t border-line px-3">
            {MCP_RESOURCES.map(({ uri, description }) => (
              <li key={uri} className="border-t border-line py-2.5 first:border-t-0">
                <code className="font-mono text-xs text-accent-soft select-text">{uri}</code>
                <p className="mt-1 text-xs text-muted">{description}</p>
              </li>
            ))}
          </ul>
        </details>
      </div>
    </Card>
  );
}

export function McpView() {
  const { data: info, error, retry } = useLiveQuery(() => api.getMcpSetupInfo());
  if (!info) {
    return (
      <View>
        <LoadState error={error} onRetry={retry} />
      </View>
    );
  }
  return (
    <View>
      <StatusRow info={info} />
      <SetupCard info={info} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <PromptsCard />
        <ToolsCard />
      </div>
    </View>
  );
}
