import { CloudDownload, ExternalLink, FileSearch, Link2 } from 'lucide-react';
import type { RegistrySyncStatus } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { BUSY, useActions } from '../../context/useActions';
import { formatDateTime, plural } from '../../lib/format';
import { RegistryOrigin } from '../brokers/RegistryBanner';
import { DatasetBadges, datasetCoverage } from '../brokers/RegistryDetails';
import { RegistrySyncButton } from '../brokers/RegistryDiffModal';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { SettingRow } from '../ui/SettingRow';
import { Fact } from '../ui/SlideOverDrawer';

export function RegistryCard({ status }: { status: RegistrySyncStatus }) {
  const { isBusy } = useApp();
  const { openUrl, checkLinks, checkPages } = useActions();
  const { sourceRepo, license, totalBrokers, registryBrokers, lastSyncedAt, lastAdded, lastUpdated } = status;
  return (
    <Card>
      <CardHeader
        title="Data Broker Registry (GitHub)"
        subtitle="Opt-out links, privacy emails, requirements and removal steps from an open-source registry"
        action={<RegistrySyncButton icon={CloudDownload}>Sync Now from GitHub</RegistrySyncButton>}
      />
      {status.contentHash && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <DatasetBadges dataset={status} />
          <span className="text-xs text-muted tabular-nums">{datasetCoverage(status)}</span>
        </div>
      )}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
        <Fact label="Source">
          <button
            type="button"
            onClick={() => void openUrl(`https://github.com/${sourceRepo}`)}
            className="inline-flex items-center gap-1 text-left break-all text-accent-soft underline-offset-2 hover:underline"
          >
            {sourceRepo}
            <ExternalLink className="size-3 shrink-0" aria-hidden />
          </button>
        </Fact>
        <Fact label="Data license">{license}</Fact>
        <Fact label="Brokers tracked">
          {plural(totalBrokers, 'broker')}
          {registryBrokers > 0 && `, ${registryBrokers} from the registry`}
        </Fact>
        <Fact label="Last synced">{lastSyncedAt ? formatDateTime(lastSyncedAt) : 'Never'}</Fact>
      </dl>
      <p className="mt-4 text-xs leading-relaxed text-faint">
        {lastSyncedAt && (
          <>
            <RegistryOrigin status={status} />: {lastAdded} added, {lastUpdated} updated.{' '}
          </>
        )}
        A sync downloads two public files, checks the data against its published SHA-256 hash, and sends nothing about you. It adds missing brokers and refreshes registry
        details, and never changes your statuses, notes or removal history. If GitHub cannot be reached, the copy that
        ships with the app is used.
      </p>
      <ul className="mt-4 border-t border-line pt-4">
        <SettingRow
          title="Opt-out links"
          description="Checks 50 opt-out URLs, those checked longest ago first, and automatically marks parked/for-sale or dead domains as Defunct. Also finds links that lead to somebody else’s site."
          control={
            <Button icon={Link2} busy={isBusy(BUSY.links())} onClick={() => void checkLinks({ limit: 50 })}>
              Check Opt-Out Links
            </Button>
          }
        />
        <SettingRow
          title="Opt-out page changes"
          description="Compares 25 pages with how they looked last time. The first look at a page only records it."
          control={
            <Button icon={FileSearch} busy={isBusy(BUSY.pages())} onClick={() => void checkPages({ limit: 25 })}>
              Check Page Changes
            </Button>
          }
        />
      </ul>
    </Card>
  );
}
