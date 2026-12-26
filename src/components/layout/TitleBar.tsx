import { PanelLeft, Radar, Search, ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { cx } from '../../lib/cx';
import { scoreTone } from '../../lib/format';
import { NAV_ITEMS } from '../../lib/navigation';
import { Button, IconButton } from '../ui/Button';

const IS_MAC = navigator.userAgent.includes('Mac OS');
const SYNC_NOTICE_MS = 3000;

/** Pulses when a change arrives from outside this window, such as from the MCP server. */
function SyncIndicator() {
  const { lastExternalSyncAt, navigate } = useApp();
  const [isFresh, setIsFresh] = useState(false);
  useEffect(() => {
    if (lastExternalSyncAt === null) return;
    setIsFresh(true);
    const timer = setTimeout(() => setIsFresh(false), SYNC_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [lastExternalSyncAt]);

  return (
    <button
      type="button"
      onClick={() => navigate('mcp')}
      title="Changes made by a connected AI assistant appear here live"
      className={cx(
        'no-drag flex h-7.5 items-center gap-2 rounded-lg px-2.5 text-xs font-medium transition-colors hover:bg-white/8',
        isFresh ? 'bg-protected/12 text-protected' : 'text-muted',
      )}
    >
      <span className="relative flex size-2">
        {isFresh && (
          <span key={lastExternalSyncAt} className="absolute inset-0 animate-sync rounded-full bg-protected" />
        )}
        <span className="relative size-2 rounded-full bg-protected" />
      </span>
      <span role="status" className="min-w-10 text-left">
        {isFresh ? 'Synced' : 'Live'}
      </span>
    </button>
  );
}

/** Shown until there is a profile, when none of the usual controls have anything to act on. */
export function SetupTitleBar({ title }: { title?: string }) {
  return (
    <header className={cx('drag flex h-13 shrink-0 items-center border-b border-line bg-chrome', IS_MAC ? 'pl-20' : 'pl-3.5')}>
      {title && <h1 className="pl-1.5 text-sm font-semibold">{title}</h1>}
    </header>
  );
}

export function TitleBar({ onToggleSidebar }: { onToggleSidebar(): void }) {
  const { navigation, navigate, overview, setQuickSearchOpen, startScan, scan } = useApp();
  const page = NAV_ITEMS.find((item) => item.route === navigation.route)!;

  return (
    <header
      className={cx(
        'drag flex h-13 shrink-0 items-center gap-2 border-b border-line bg-chrome pr-3.5',
        IS_MAC ? 'pl-20' : 'pl-3.5',
      )}
    >
      <IconButton icon={PanelLeft} label="Toggle sidebar" onClick={onToggleSidebar} className="no-drag" />
      <div className="flex min-w-0 flex-1 items-center gap-2.5 pl-1.5">
        <h1 className="truncate text-sm font-semibold">{page.title ?? page.label}</h1>
        {overview && (
          <span className="truncate rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-faint tabular-nums ring-1 ring-line ring-inset">
            {page.context(overview)}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => setQuickSearchOpen(true)}
        className="no-drag flex h-7.5 w-44 items-center gap-2 rounded-lg bg-app/70 px-2.5 text-xs text-faint ring-1 ring-line-strong transition-colors ring-inset hover:bg-hover hover:text-muted xl:w-56"
      >
        <Search className="size-3.5" aria-hidden />
        <span className="flex-1 text-left">Quick search</span>
        <kbd className="font-sans text-[11px]">{IS_MAC ? '⌘K' : 'Ctrl K'}</kbd>
      </button>
      <SyncIndicator />
      {overview && (
        <button
          type="button"
          onClick={() => navigate('dashboard')}
          title={`Privacy score: ${scoreTone(overview.privacyScore).label}`}
          aria-label={`Privacy score ${overview.privacyScore}`}
          className="no-drag flex h-7.5 items-center gap-1.5 rounded-lg px-2 text-xs font-semibold tabular-nums transition-colors hover:bg-white/8"
        >
          <ShieldCheck className={cx('size-4', scoreTone(overview.privacyScore).text)} aria-hidden />
          {overview.privacyScore}
        </button>
      )}
      <Button
        variant="primary"
        icon={Radar}
        className="no-drag ml-1 h-7.5 px-3 text-xs"
        busy={scan.phase === 'running'}
        onClick={startScan}
      >
        Run Exposure Scan
      </Button>
    </header>
  );
}
