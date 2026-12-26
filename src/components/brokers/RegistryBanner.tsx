import { BookOpenCheck, CloudDownload, RefreshCw } from 'lucide-react';
import { REGISTRY_SNAPSHOT_COUNT } from '../../../shared/registry';
import type { RegistrySyncStatus } from '../../../shared/types';
import { useLiveQuery } from '../../context/AppContext';
import { useActions } from '../../context/useActions';
import { api } from '../../lib/api';
import { plural } from '../../lib/format';
import { TimeAgo } from '../ui/TimeAgo';
import { DatasetBadges, datasetCoverage } from './RegistryDetails';
import { RegistrySyncButton } from './RegistryDiffModal';

/** Fewer brokers than this means that the registry has not really been imported. */
const FULL_REGISTRY_MIN = 100;

/** Says where the last import came from, because the bundled copy can be older than the one on GitHub. */
export function RegistryOrigin({ status }: { status: RegistrySyncStatus }) {
  if (!status.lastSyncedAt) return <>Not synced yet</>;
  return (
    <>
      {status.source === 'github' ? 'Synced from GitHub ' : 'Imported from the bundled copy '}
      <TimeAgo iso={status.lastSyncedAt} />
      {status.usedFallback && ' (GitHub could not be used)'}
    </>
  );
}

/** Offers the full broker registry, and shrinks to a status line once it has been imported. */
export function RegistryBanner({ starterCount }: { starterCount: number }) {
  const { openUrl } = useActions();
  const { data: status } = useLiveQuery(() => api.getRegistrySyncStatus());
  if (!status) return null;
  const repoLink = (
    <button
      type="button"
      onClick={() => void openUrl(`https://github.com/${status.sourceRepo}`)}
      className="font-mono text-[11px] text-muted underline-offset-2 hover:text-ink hover:underline"
    >
      {status.sourceRepo}
    </button>
  );

  if (!status.lastSyncedAt || status.totalBrokers < FULL_REGISTRY_MIN) {
    return (
      <section
        aria-label="GitHub broker registry"
        className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-accent/8 px-4 py-3 ring-1 ring-accent/30 ring-inset"
      >
        <CloudDownload className="size-4 shrink-0 text-accent-soft" aria-hidden />
        <p className="min-w-64 flex-1 text-xs leading-relaxed text-muted">
          <span className="font-semibold text-ink">{plural(starterCount, 'starter broker')} loaded</span> · Import{' '}
          {REGISTRY_SNAPSHOT_COUNT}+ brokers with removal steps, opt-out links & privacy emails from GitHub{' '}
          <span className="whitespace-nowrap">({repoLink}).</span> Nothing about you is sent.
        </p>
        <RegistrySyncButton variant="primary" icon={CloudDownload}>
          Sync from GitHub
        </RegistrySyncButton>
      </section>
    );
  }
  return (
    <section aria-label="GitHub broker registry" className="flex flex-wrap items-center gap-2 text-xs text-muted">
      <span className="inline-flex items-center gap-1.5 rounded-full bg-protected/10 px-2.5 py-1 text-protected ring-1 ring-protected/25 ring-inset">
        <BookOpenCheck className="size-3.5" aria-hidden />
        <span className="tabular-nums">
          {plural(status.totalBrokers, 'broker')} · <RegistryOrigin status={status} />
        </span>
      </span>
      <DatasetBadges dataset={status} />
      <span className="text-[11px] text-faint tabular-nums">{datasetCoverage(status)}</span>
      {repoLink}
      <RegistrySyncButton size="sm" variant="ghost" icon={RefreshCw}>
        Re-sync
      </RegistrySyncButton>
    </section>
  );
}
