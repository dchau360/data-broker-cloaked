import { ArrowRight, ShieldQuestion } from 'lucide-react';
import type { BrokerStatus, DataBroker, SafetySettings } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { SAFETY_CARD_ID } from '../settings/SafetySettingsCard';

const UNCONFIRMED: BrokerStatus[] = ['unscanned', 'clear', 'manual_check', 'defunct'];

export const isUnconfirmed = (broker: DataBroker) => UNCONFIRMED.includes(broker.status);

/** Mirrors the check in the core service. Until the settings have loaded, the default applies: on. */
export const isHeldByGuardrail = (broker: DataBroker, safety: SafetySettings | undefined) =>
  safety?.confirmedListingsOnly !== false && isUnconfirmed(broker);

/** Says why opt-outs to this broker are held back, and what to do about it. */
export function ConfirmedListingNotice({ isDefunct = false }: { isDefunct?: boolean }) {
  const { navigate } = useApp();
  return (
    <div className="flex items-start gap-2 rounded-lg bg-white/5 px-3 py-2.5 text-xs leading-relaxed text-muted ring-1 ring-line-strong ring-inset">
      <ShieldQuestion className="mt-0.5 size-3.5 shrink-0 text-accent-soft" aria-hidden />
      <div>
        <p>
          {isDefunct ? (
            <>
              <span className="font-semibold text-ink">Opt-outs are held because this broker is defunct.</span> Whoever has
              its domain now should not get your details.
            </>
          ) : (
            <>
              <span className="font-semibold text-ink">Opt-outs are held until a listing is confirmed.</span> Check that this
              broker really lists you first, so that you do not hand your details to a site that never had them.
            </>
          )}
        </p>
        <button
          type="button"
          onClick={() => navigate('settings', { entityId: SAFETY_CARD_ID })}
          className="mt-1 inline-flex items-center gap-1 text-accent-soft hover:underline"
        >
          Confirmed Listings Only in Settings
          <ArrowRight className="size-3" aria-hidden />
        </button>
      </div>
    </div>
  );
}
