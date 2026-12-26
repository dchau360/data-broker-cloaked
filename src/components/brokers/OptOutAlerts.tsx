import { FileWarning, Link2Off, ShieldAlert } from 'lucide-react';
import type { DataBroker } from '../../../shared/types';
import { cx } from '../../lib/cx';
import { Badge } from '../ui/Badges';

export const hasLinkWarning = (b: DataBroker) => Boolean(b.linkRedirectWarning) || b.linkStatus === 'broken';
/** Unset again once the user has reviewed the change; `pageChangedAt` stays. */
export const hasPageChange = (b: DataBroker) => b.pageChangeSummary !== undefined;

/** What the last checks of the opt-out link and page found that the user should know before opening it. */
export function OptOutAlerts({ broker, className }: { broker: DataBroker; className?: string }) {
  if (!hasLinkWarning(broker) && !hasPageChange(broker)) return null;
  return (
    <div className={cx('flex flex-wrap items-center gap-1', className)}>
      {broker.linkRedirectWarning ? (
        <span className="inline-flex" title={broker.linkRedirectWarning}>
          <Badge className="bg-danger/15 text-danger ring-danger/40">
            <ShieldAlert className="size-3" aria-hidden />
            {broker.linkStatus === 'broken' ? 'Parked / For Sale' : 'Untrusted Redirect'}
          </Badge>
        </span>
      ) : (
        broker.linkStatus === 'broken' && (
          <span className="inline-flex" title="The opt-out link did not work when it was last checked">
            <Badge className="bg-danger/10 text-danger ring-danger/30">
              <Link2Off className="size-3" aria-hidden />
              Broken Link
            </Badge>
          </span>
        )
      )}
      {hasPageChange(broker) && (
        <span className="inline-flex" title={broker.pageChangeSummary}>
          <Badge className="bg-warn/10 text-warn ring-warn/30">
            <FileWarning className="size-3" aria-hidden />
            Page Changed
          </Badge>
        </span>
      )}
    </div>
  );
}
