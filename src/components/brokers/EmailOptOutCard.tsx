import { ArrowRight, Fingerprint, Mail, Send, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { checkDomainTrust } from '../../../core/domain-trust';
import type { BrokerDetailResponse, OptOutContact } from '../../../shared/types';
import { useApp, useLiveQuery } from '../../context/AppContext';
import { BUSY, useActions } from '../../context/useActions';
import { api } from '../../lib/api';
import { cx } from '../../lib/cx';
import { SMTP_CARD_ID } from '../settings/SmtpSettingsCard';
import { Button } from '../ui/Button';
import { Field, Input } from '../ui/Fields';
import { ConfirmedListingNotice, isHeldByGuardrail } from './ConfirmedListingNotice';
import { DomainTrustBadge } from './DomainTrust';

/** Says which alias the letter gives for replies. Nothing when it gives the profile's own address. */
export function AliasReplyBadge({
  contact: { usingAliasEmail, optOutReplyEmail },
  className,
}: {
  contact: OptOutContact;
  className?: string;
}) {
  if (!usingAliasEmail) return null;
  return (
    <p className={cx('flex items-start gap-1.5 text-xs text-accent-soft', className)}>
      <Fingerprint className="mt-px size-3.5 shrink-0" aria-hidden />
      <span>
        Using Cloaked alias reply address: <span className="font-medium break-all select-text">{optOutReplyEmail}</span>
      </span>
    </p>
  );
}

/** Enough of an address to have a domain. Before that, there is nothing to compare. */
const HAS_DOMAIN = /@[^@\s]+\.[^@\s.]{2,}$/;

/** Sends the opt-out letter to the broker for real: as a draft in the user's mail app, or through their mail server. */
export function EmailOptOutCard({ detail }: { detail: BrokerDetailResponse }) {
  const { broker } = detail;
  const { overview, navigate, isBusy, safety } = useApp();
  const { openMailDraft, markMailSent, sendOptOutEmail } = useActions();
  const { data: smtp } = useLiveQuery(() => api.getSmtpSettings());
  const [recipientDraft, setRecipientDraft] = useState<string>();
  /** Where the open draft is addressed, until the user says whether it was sent. */
  const [draftedTo, setDraftedTo] = useState<string>();
  const [isConfirmed, setIsConfirmed] = useState(false);
  /** The foreign address that the user vouched for. Another address has to be verified again. */
  const [verifiedAddress, setVerifiedAddress] = useState<string>();

  const recipient = recipientDraft ?? broker.privacyEmail ?? '';
  const to = recipient.trim();
  const isDemo = overview?.isDemoMode ?? false;
  const isSensitive = broker.removalTier === 'sensitive';
  const isSmtpReady = Boolean(smtp?.enabled && smtp.host);
  const busy = isBusy(BUSY.broker(broker.id));

  const trust = HAS_DOMAIN.test(to) ? checkDomainTrust(broker.domain, { email: to }) : undefined;
  const isStrict = safety?.strictDomainMatch !== false;
  const isForeign = isStrict && (trust?.emailMismatch ?? false);
  const allowCrossDomain = isForeign && verifiedAddress === to;
  const isHeld = isHeldByGuardrail(broker, safety);

  /** What keeps both ways of sending from being used. */
  const safetyBlocker = isHeld
    ? broker.status === 'defunct'
      ? 'This broker is marked defunct'
      : 'Confirm first that this broker lists you'
    : isForeign && !allowCrossDomain
      ? 'Confirm below that you have verified this address'
      : undefined;
  const smtpBlocker = isDemo
    ? 'Disabled in Demo Mode so sample data is never emailed'
    : !isSmtpReady
      ? 'Set up your mail server in Settings first'
      : !to
        ? 'Enter the broker’s privacy email address first'
        : safetyBlocker
          ? safetyBlocker
          : isSensitive && !isConfirmed
            ? 'Confirm below that you choose to share this information'
            : undefined;

  const openDraft = async () => {
    const opened = await openMailDraft(broker, to, { allowCrossDomain });
    if (opened) setDraftedTo(opened.to);
  };
  const markSent = async () => {
    if (draftedTo && (await markMailSent(broker, draftedTo))) setDraftedTo(undefined);
  };
  const send = async () => {
    // Agreeing to share is a decision for this one email.
    if (await sendOptOutEmail(broker, to, { confirmSensitiveSharing: isSensitive && isConfirmed, allowCrossDomain })) setIsConfirmed(false);
  };

  return (
    <div className="space-y-3 rounded-xl border border-line bg-card p-4">
      <Field label="Broker’s privacy email" hint="Verify this broker's current privacy email address before sending personal info.">
        <Input
          type="email"
          value={recipient}
          onChange={(event) => setRecipientDraft(event.target.value)}
          placeholder={`privacy@${broker.domain}`}
          autoComplete="off"
        />
      </Field>
      {trust && (
        <div className="flex">
          <DomainTrustBadge trust={trust} />
        </div>
      )}
      <AliasReplyBadge contact={detail} />

      {isHeld && <ConfirmedListingNotice isDefunct={broker.status === 'defunct'} />}
      {isForeign && (
        <div className="space-y-2.5 rounded-lg bg-warn/10 px-3 py-2.5 text-xs leading-relaxed ring-1 ring-warn/30 ring-inset">
          <p className="flex items-start gap-2 text-warn">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">{trust?.warning}</span>
          </p>
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={allowCrossDomain}
              onChange={(event) => setVerifiedAddress(event.target.checked ? to : undefined)}
              className="mt-0.5 size-3.5 shrink-0 accent-accent"
            />
            I’ve verified this email belongs to this broker — allow anyway
          </label>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        {/* The spans keep the tooltips working while the buttons are disabled. */}
        <span title={safetyBlocker} className="grid">
          <Button icon={Mail} disabled={!to || safetyBlocker !== undefined} busy={busy} onClick={() => void openDraft()}>
            Open Draft in Mail App
          </Button>
        </span>
        <span title={smtpBlocker} className="grid">
          <Button icon={Send} variant={smtpBlocker ? 'secondary' : 'primary'} disabled={smtpBlocker !== undefined} busy={busy} onClick={() => void send()}>
            Send Directly via SMTP
          </Button>
        </span>
      </div>

      {draftedTo && (
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-lg bg-accent/10 px-3 py-2.5 text-xs ring-1 ring-accent/30 ring-inset">
          <p className="min-w-40 flex-1">
            <span className="font-medium">Mail draft opened — did you send it?</span>
            <span className="block text-[11px] break-all text-faint">To {draftedTo}</span>
          </p>
          <Button size="sm" variant="primary" busy={busy} onClick={() => void markSent()}>
            Yes, Mark Sent
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDraftedTo(undefined)}>
            Not Yet
          </Button>
        </div>
      )}

      {isDemo ? (
        <p className="text-[11px] text-faint">Direct sending is disabled in Demo Mode so sample data is never emailed.</p>
      ) : smtp && !isSmtpReady ? (
        <button
          type="button"
          onClick={() => navigate('settings', { entityId: SMTP_CARD_ID })}
          className="inline-flex items-center gap-1 text-xs text-accent-soft hover:underline"
        >
          Configure SMTP in Settings
          <ArrowRight className="size-3" aria-hidden />
        </button>
      ) : (
        isSmtpReady &&
        isSensitive && (
          <label className="flex cursor-pointer items-start gap-2.5 rounded-lg bg-white/3 px-3 py-2.5 text-xs leading-relaxed ring-1 ring-line ring-inset hover:bg-white/5">
            <input
              type="checkbox"
              checked={isConfirmed}
              onChange={(event) => setIsConfirmed(event.target.checked)}
              className="mt-0.5 size-3.5 shrink-0 accent-accent"
            />
            I’ve read the letter below and what this broker requires, and choose to share it by email
          </label>
        )
      )}
    </div>
  );
}
