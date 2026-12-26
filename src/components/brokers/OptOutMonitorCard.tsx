import { CheckCheck, FileSearch, FileWarning, Link2, ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import type { BrokerDetailResponse } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { BUSY, useActions } from '../../context/useActions';
import { LINK_STYLES } from '../../lib/format';
import { LinkStatusBadge } from '../ui/Badges';
import { Button } from '../ui/Button';
import { TimeAgo } from '../ui/TimeAgo';

function Entry({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      <dt className="w-24 shrink-0 text-faint">{label}</dt>
      <dd className="min-w-0 flex-1">{children}</dd>
    </div>
  );
}

/** Third-party addresses are shown as text, so that a suspicious one is not a click away. */
const Address = ({ value }: { value: string }) => (
  <span className="font-mono text-[11px] break-all text-muted select-text">{value}</span>
);

/** Whether the opt-out link still works and stays with the broker, and whether its page has changed. */
export function OptOutMonitorCard({ detail }: { detail: BrokerDetailResponse }) {
  const { broker, registryOptOutUrl } = detail;
  const { isBusy } = useApp();
  const { checkLink, checkPage, acknowledgePageChange } = useActions();
  const { linkStatus, linkHttpStatus, linkCheckedAt, linkFinalUrl, linkRedirectWarning, pageChangedAt, pageChangeSummary } = broker;

  return (
    <div className="space-y-3.5 rounded-xl bg-card p-4 text-xs leading-relaxed ring-1 ring-line ring-inset">
      {linkRedirectWarning && (
        <div role="alert" className="flex items-start gap-2.5 rounded-lg bg-danger/12 px-3 py-2.5 ring-1 ring-danger/40 ring-inset">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden />
          <div className="min-w-0">
            <p className="font-semibold break-words text-danger select-text">{linkRedirectWarning}</p>
            <p className="mt-0.5 text-muted">
              {linkStatus === 'broken'
                ? 'Do not enter anything there. Look at the site, and mark the broker defunct if it is gone.'
                : 'Do not enter anything there. Start from the broker’s home page and look for its privacy link instead.'}
            </p>
          </div>
        </div>
      )}

      {pageChangeSummary && (
        <div role="status" className="flex items-start gap-2.5 rounded-lg bg-warn/10 px-3 py-2.5 ring-1 ring-warn/30 ring-inset">
          <FileWarning className="mt-0.5 size-4 shrink-0 text-warn" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-warn">
              Opt-out page changed{pageChangedAt && <> <TimeAgo iso={pageChangedAt} /></>}
            </p>
            <p className="mt-1 break-words select-text">{pageChangeSummary}</p>
            <p className="mt-1 text-muted">Read the page again before you follow the steps on record.</p>
            <Button
              size="sm"
              variant="warn"
              icon={CheckCheck}
              busy={isBusy(BUSY.acknowledge(broker.id))}
              onClick={() => void acknowledgePageChange(broker)}
              className="mt-2.5"
            >
              Mark Reviewed
            </Button>
          </div>
        </div>
      )}

      <dl className="space-y-2">
        <Entry label="Link status">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <LinkStatusBadge status={linkStatus} />
            {linkHttpStatus !== undefined && <span className="text-muted tabular-nums">HTTP {linkHttpStatus}</span>}
            {!linkRedirectWarning && <span className="text-faint">{LINK_STYLES[linkStatus].hint}</span>}
          </span>
        </Entry>
        <Entry label="Last checked">
          {linkCheckedAt ? (
            <TimeAgo iso={linkCheckedAt} />
          ) : linkStatus === 'unknown' ? (
            'Never'
          ) : (
            'Not by this app: the status is from the registry'
          )}
        </Entry>
        <Entry label="Opt-out page">
          {registryOptOutUrl ? <Address value={registryOptOutUrl} /> : 'None on record, so the home page is checked'}
        </Entry>
        {(linkStatus === 'redirect' || linkRedirectWarning) && linkFinalUrl && (
          <Entry label="Leads to">
            <Address value={linkFinalUrl} />
          </Entry>
        )}
        {pageChangedAt && !pageChangeSummary && (
          <Entry label="Last change">
            <TimeAgo iso={pageChangedAt} />, reviewed
          </Entry>
        )}
      </dl>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" icon={Link2} busy={isBusy(BUSY.links(broker.id))} onClick={() => void checkLink(broker)}>
          Check Link
        </Button>
        <Button size="sm" icon={FileSearch} busy={isBusy(BUSY.pages(broker.id))} onClick={() => void checkPage(broker)}>
          Check Page Snapshot
        </Button>
      </div>
      <p className="text-[11px] text-faint">Each check opens the page once and sends nothing about you.</p>
    </div>
  );
}
