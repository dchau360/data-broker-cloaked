import { Ban, EyeOff, Landmark, ShieldOff, TriangleAlert } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { CA_DROP_URL } from '../../../shared/registry';
import type { BrokerDetailResponse, BrokerStatus, DataBroker } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { BUSY, useActions } from '../../context/useActions';
import { cx } from '../../lib/cx';
import { AUTOMATION_LABELS } from '../../lib/format';
import { RequiredInfoTags } from '../lookup/LookupResults';
import { TierBadge } from '../ui/Badges';
import { Button } from '../ui/Button';
import { ConfirmedListingNotice, isHeldByGuardrail, isUnconfirmed } from './ConfirmedListingNotice';
import { LastCheck, SiteButtons } from './ManualCheckPanel';
import { PrivateInfoGuidance } from './PrivateInfoGuidance';
import { RequirementPills } from './RegistryDetails';

/** Statuses in which the user has something to decide. */
const OPEN: BrokerStatus[] = ['exposed', 'relisted', 'skipped'];

const NOTHING_EXPOSED: Partial<Record<BrokerStatus, string>> = {
  unscanned: 'Not scanned yet',
  clear: 'No listing found',
  manual_check: 'Unknown until you check the site',
  defunct: 'The site is no longer in business',
};

function Side({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-lg bg-app/50 p-3 ring-1 ring-line ring-inset">
      <h4 className="mb-2 text-[11px] font-medium text-faint">{title}</h4>
      {children}
    </div>
  );
}

function BasicDecision({ broker }: { broker: DataBroker }) {
  const { isBusy } = useApp();
  const { requestRemoval } = useActions();
  return (
    <Button
      variant="primary"
      icon={ShieldOff}
      busy={isBusy(BUSY.broker(broker.id))}
      onClick={() => void requestRemoval(broker)}
      className="w-full"
    >
      Request Removal
    </Button>
  );
}

function SensitiveDecision({ broker }: { broker: DataBroker }) {
  const { isBusy } = useApp();
  const { requestRemoval, skipBroker } = useActions();
  const [isConfirmed, setIsConfirmed] = useState(false);
  const busy = isBusy(BUSY.broker(broker.id));
  return (
    <div className="space-y-3">
      <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-white/3 px-3 py-2.5 text-xs leading-relaxed ring-1 ring-line ring-inset hover:bg-white/5">
        <input
          type="checkbox"
          checked={isConfirmed}
          onChange={(event) => setIsConfirmed(event.target.checked)}
          className="mt-0.5 size-3.5 shrink-0 accent-accent"
        />
        I’ve reviewed what this broker requires and choose to share it
      </label>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          icon={ShieldOff}
          disabled={!isConfirmed}
          busy={busy}
          onClick={() => void requestRemoval(broker, { confirmSensitiveSharing: true })}
          className="flex-1"
        >
          Confirm & Request Removal
        </Button>
        {/* While a check is due, skipping is one of the answers to it. Without a listing there is nothing to skip. */}
        {broker.status !== 'skipped' && !isUnconfirmed(broker) && (
          <Button icon={EyeOff} disabled={busy} onClick={() => void skipBroker(broker)} className="flex-1">
            Skip — Don’t Share Private Info
          </Button>
        )}
      </div>
      {broker.status === 'action_required' && (
        <p className="text-[11px] leading-relaxed text-faint">
          Confirming submits the request again. If you have already done what it asked, complete the verification below
          instead.
        </p>
      )}
    </div>
  );
}

/** What a broker shows against what it wants, and the decision that follows from that. */
export function SafetyCheckCard({ detail }: { detail: BrokerDetailResponse }) {
  const { broker } = detail;
  const { safety } = useApp();
  const { openUrl } = useActions();
  const automation = AUTOMATION_LABELS[broker.automationTier];
  const isSensitive = broker.removalTier === 'sensitive';
  const isHeld = isHeldByGuardrail(broker, safety);
  const canDecide =
    broker.status !== 'defunct' &&
    (OPEN.includes(broker.status) || isUnconfirmed(broker) || (isSensitive && broker.status === 'action_required'));

  return (
    <section
      aria-label="Data-sharing safety check"
      className={cx('space-y-3.5 rounded-xl border bg-card p-4', isSensitive ? 'border-warn/30' : 'border-protected/25')}
    >
      <header className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">Data-Sharing Safety Check</h3>
        <TierBadge tier={broker.removalTier} />
      </header>

      <RequirementPills broker={broker} />

      {broker.status === 'skipped' && (
        <p role="status" className="flex items-start gap-2 rounded-lg bg-white/5 px-3 py-2.5 text-xs leading-relaxed text-muted ring-1 ring-line-strong ring-inset">
          <EyeOff className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            <span className="font-semibold text-ink">Skipped</span> —{' '}
            {isSensitive
              ? 'You chose not to share private info with this broker.'
              : 'You chose not to request this removal.'}{' '}
            Your listing stays online. You can change your mind below at any time.
          </span>
        </p>
      )}

      {broker.status === 'defunct' && (
        <p role="status" className="flex items-start gap-2 rounded-lg bg-white/5 px-3 py-2.5 text-xs leading-relaxed text-muted ring-1 ring-line-strong ring-inset">
          <Ban className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span>
            <span className="font-semibold text-ink">Defunct</span> — This site is gone, parked or for sale. Scans and bulk
            removals leave it out, and it does not count for or against your score. If it comes back, re-scan it or change
            its status below.
          </span>
        </p>
      )}

      <LastCheck detail={detail} />

      <div className="grid grid-cols-2 gap-2.5">
        <Side title="What they currently expose">
          {broker.exposedFields.length ? (
            <ul className="flex flex-wrap gap-1">
              {broker.exposedFields.map((field) => (
                <li key={field} className="rounded-md bg-white/5 px-1.5 py-0.5 text-[11px] text-muted">
                  {field}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-faint">{NOTHING_EXPOSED[broker.status] ?? 'Nothing on record'}</p>
          )}
        </Side>
        <Side title="What they ask you to share to remove it">
          {broker.requiredInfoToRemove.length ? (
            <RequiredInfoTags items={broker.requiredInfoToRemove} />
          ) : (
            <p className="text-xs text-faint">Nothing on record</p>
          )}
        </Side>
      </div>

      {broker.asksMoreThanExposed && (
        <p className="flex items-start gap-2 rounded-lg bg-warn/10 px-3 py-2.5 text-xs leading-relaxed font-medium text-warn ring-1 ring-warn/30 ring-inset">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          This site asks for more sensitive information than it currently exposes. Decide whether removing this listing
          is worth sharing those details.
        </p>
      )}

      <div>
        <h4 className="text-xs font-semibold">Trust & redaction guidance</h4>
        <p className="mt-1 text-xs leading-relaxed text-muted select-text">{broker.sharingRiskNote}</p>
        <p className="mt-1.5 text-xs leading-relaxed text-muted">
          <span className="font-medium text-ink">{automation.label} opt-out:</span> {automation.hint.toLowerCase()}.
        </p>
      </div>

      {broker.caDropEligible && (
        <p className="flex items-start gap-2 text-xs leading-relaxed text-muted">
          <Landmark className="mt-0.5 size-3.5 shrink-0 text-accent-soft" aria-hidden />
          <span>
            Live in California? One free request at{' '}
            <button
              type="button"
              onClick={() => void openUrl(CA_DROP_URL)}
              className="text-accent-soft underline-offset-2 hover:underline"
            >
              privacy.ca.gov
            </button>{' '}
            goes to every data broker registered with the state.
          </span>
        </p>
      )}

      <SiteButtons detail={detail} />

      {isSensitive && <PrivateInfoGuidance variant="broker" />}

      {canDecide && (
        <div className="border-t border-line pt-3.5">
          {isHeld ? (
            <ConfirmedListingNotice />
          ) : isSensitive ? (
            // A new status is a new decision, so it starts unconfirmed.
            <SensitiveDecision key={broker.status} broker={broker} />
          ) : (
            <BasicDecision broker={broker} />
          )}
        </div>
      )}
    </section>
  );
}
