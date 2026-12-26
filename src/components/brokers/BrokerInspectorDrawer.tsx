import { ChevronRight, ExternalLink, ListChecks, RefreshCw, Repeat, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  BROKER_STATUSES,
  type BrokerDetailResponse,
  type BrokerEvent,
  type BrokerStatus,
  type DataBroker,
} from '../../../shared/types';
import { useApp, useLiveQuery } from '../../context/AppContext';
import { BUSY, useActions } from '../../context/useActions';
import { api } from '../../lib/api';
import { cx } from '../../lib/cx';
import { AUTOMATION_LABELS, EVENT_DOTS, METHOD_LABELS, STATUS_STYLES, formatDate, formatDateTime, plural } from '../../lib/format';
import { Badge, BrokerStatusBadge, CategoryBadge, PriorityBadge, RiskBadge } from '../ui/Badges';
import { Button, IconButton } from '../ui/Button';
import { LoadState } from '../ui/Card';
import { CopyButton } from '../ui/CopyButton';
import { Field, Select, TextArea } from '../ui/Fields';
import { Monogram } from '../ui/Monogram';
import { DrawerSection, Fact, SlideOverDrawer } from '../ui/SlideOverDrawer';
import { TimeAgo } from '../ui/TimeAgo';
import { CaDropPill } from './CaDrop';
import { DomainTrustBadge } from './DomainTrust';
import { AliasReplyBadge, EmailOptOutCard } from './EmailOptOutCard';
import { EmailSubmissionSection } from './EmailSubmissionCard';
import { ExposedDetailsChecklist } from './ExposedDetailsChecklist';
import { OptOutAlerts } from './OptOutAlerts';
import { OptOutMonitorCard } from './OptOutMonitorCard';
import { RemovalInstructions } from './RemovalInstructions';
import { SafetyCheckCard } from './SafetyCheckCard';
import { VerificationForm, VerificationSteps } from './VerificationForm';

const STATUS_OPTIONS = BROKER_STATUSES.map((value) => ({ value, label: STATUS_STYLES[value].label }));

/** Statuses in which a listing is on record, so that what it shows can be corrected. */
const LISTED: BrokerStatus[] = ['exposed', 'relisted', 'in_progress', 'action_required'];

/** What the listing shows, and a checklist to correct it. */
function ExposedData({ broker }: { broker: DataBroker }) {
  const { isBusy, profile } = useApp();
  const { updateExposedDetails } = useActions();
  const [isOpen, setIsOpen] = useState(false);
  const canEdit = LISTED.includes(broker.status) && profile !== undefined;
  const isEditing = canEdit && isOpen;
  const preview = Object.entries(broker.exposedDataPreview);

  return (
    <DrawerSection
      title="Exposed personal data"
      action={
        canEdit && (
          <Button size="sm" icon={ListChecks} aria-expanded={isEditing} onClick={() => setIsOpen(!isOpen)}>
            Edit Details
          </Button>
        )
      }
    >
      {isEditing ? (
        <ExposedDetailsChecklist
          profile={profile}
          listing={broker}
          isEditing
          busy={isBusy(BUSY.broker(broker.id))}
          onSave={async (details) => {
            if (await updateExposedDetails(broker, details)) setIsOpen(false);
          }}
          secondary={{ label: 'Cancel', onClick: () => setIsOpen(false) }}
        />
      ) : preview.length ? (
        <dl className="grid grid-cols-2 gap-2">
          {preview.map(([field, value]) => (
            <div key={field} className="rounded-lg bg-card px-3 py-2.5 ring-1 ring-line ring-inset">
              <dt className="text-[11px] text-faint">{field}</dt>
              <dd className="mt-0.5 text-[13px] break-words tabular-nums select-text">{value}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <p className="text-xs text-faint">
          {broker.status === 'clear' ? 'No personal data was found on this site.' : 'No personal data is on record for this site.'}
        </p>
      )}
    </DrawerSection>
  );
}

function Facts({ broker }: { broker: DataBroker }) {
  return (
    <dl className="grid grid-cols-3 gap-x-4 gap-y-4">
      <Fact label="Opt-out method">{METHOD_LABELS[broker.optOutMethod]}</Fact>
      <Fact label="Average removal">{plural(broker.avgRemovalDays, 'day')}</Fact>
      <Fact label="Last scanned">
        {broker.lastScannedAt ? <TimeAgo iso={broker.lastScannedAt} /> : 'Never'}
      </Fact>
      <Fact label="Request sent">{formatDate(broker.requestSentAt)}</Fact>
      <Fact label="Estimated completion">{formatDate(broker.estimatedCompletionAt)}</Fact>
      <Fact label="Removed">{formatDate(broker.removedAt)}</Fact>
      <Fact label="Automation tier">
        <span title={AUTOMATION_LABELS[broker.automationTier].hint}>{AUTOMATION_LABELS[broker.automationTier].label}</span>
      </Fact>
      <Fact label="Re-lists every">~{plural(broker.readdDays, 'day')}</Fact>
      {broker.nextRecheckDueAt && (
        <Fact label="Next re-check due">
          <span className={Date.parse(broker.nextRecheckDueAt) <= Date.now() ? 'text-warn' : undefined}>
            {formatDate(broker.nextRecheckDueAt)}
          </span>
        </Fact>
      )}
    </dl>
  );
}

/** A hand-made correction. Drafts survive live updates until they are saved. */
function ManualEditor({ broker }: { broker: DataBroker }) {
  const { isBusy, runAction, pushToast } = useApp();
  const savedNotes = broker.notes ?? '';
  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [statusDraft, setStatusDraft] = useState<BrokerStatus | null>(null);

  // A draft equal to the stored value is no longer a draft, so later updates show again.
  useEffect(() => {
    if (notesDraft === savedNotes) setNotesDraft(null);
  }, [notesDraft, savedNotes]);
  useEffect(() => {
    if (statusDraft === broker.status) setStatusDraft(null);
  }, [statusDraft, broker.status]);

  const changes = {
    ...(notesDraft !== null && notesDraft.trim() !== savedNotes && { notes: notesDraft.trim() }),
    ...(statusDraft !== null && statusDraft !== broker.status && { status: statusDraft }),
  };
  const isDirty = Object.keys(changes).length > 0;
  const key = `edit:${broker.id}`;

  const save = () =>
    runAction(key, async () => {
      const updated = await api.updateBroker(broker.id, changes);
      setNotesDraft((draft) => (draft === notesDraft && draft !== null ? (updated.notes ?? '') : draft));
      pushToast({ tone: 'success', title: `${updated.name} updated` });
    });

  return (
    <div className="space-y-3">
      <Field label="Status">
        <Select value={statusDraft ?? broker.status} options={STATUS_OPTIONS} onChange={setStatusDraft} className="w-full" />
      </Field>
      <Field label="Notes">
        <TextArea
          rows={3}
          maxLength={5000}
          value={notesDraft ?? savedNotes}
          onChange={(event) => setNotesDraft(event.target.value)}
          placeholder="Reference numbers, contacts, reminders"
        />
      </Field>
      <div className="flex justify-end">
        <Button disabled={!isDirty} busy={isBusy(key)} onClick={() => void save()}>
          Save changes
        </Button>
      </div>
    </div>
  );
}

function Timeline({ events }: { events: BrokerEvent[] }) {
  if (!events.length) return <p className="text-xs text-faint">Nothing has been recorded yet.</p>;
  return (
    <ol>
      {events.map((event, index) => (
        <li key={event.id} className="relative flex gap-3 pb-4 last:pb-0">
          {index < events.length - 1 && <span className="absolute top-3 bottom-[-6px] left-[4.5px] w-px bg-line-strong" />}
          <span className={cx('relative mt-1.5 size-2.5 shrink-0 rounded-full ring-4 ring-chrome', EVENT_DOTS[event.eventType])} />
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <p className="text-[13px] font-medium">{event.title}</p>
              <time dateTime={event.createdAt} className="shrink-0 text-[11px] text-faint tabular-nums">
                {formatDateTime(event.createdAt)}
              </time>
            </div>
            <p className="mt-0.5 text-xs leading-relaxed break-words text-muted">{event.description}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Detail({ detail }: { detail: BrokerDetailResponse }) {
  const { broker, events, optOutLetter, domainTrust } = detail;
  const { isBusy } = useApp();
  const { rescan, openUrl } = useActions();
  const isRunning = isBusy(BUSY.broker(broker.id));

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="space-y-4 px-5 pt-1 pb-5">
        <div className="flex flex-wrap gap-1.5">
          <BrokerStatusBadge status={broker.status} />
          <PriorityBadge priority={broker.priority} suffix="priority" />
          <RiskBadge risk={broker.riskLevel} suffix="risk" />
          <CategoryBadge category={broker.category} />
          {broker.reappearanceCount > 0 && (
            <Badge className="bg-danger/10 text-danger ring-danger/30">
              <Repeat className="size-3" aria-hidden />
              Reappeared {plural(broker.reappearanceCount, 'time')}
            </Badge>
          )}
          <DomainTrustBadge trust={domainTrust} />
          {broker.caDropEligible && <CaDropPill />}
          <OptOutAlerts broker={broker} />
        </div>
        {domainTrust.warning && (
          <p className="flex items-start gap-2 rounded-lg bg-warn/10 px-3 py-2.5 text-xs leading-relaxed text-warn ring-1 ring-warn/30 ring-inset">
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 break-words select-text">{domainTrust.warning}</span>
          </p>
        )}
        <SafetyCheckCard detail={detail} />
        <Facts broker={broker} />
        <Button size="sm" icon={RefreshCw} busy={isRunning} onClick={() => void rescan(broker)}>
          {broker.lastScannedAt ? 'Re-scan Broker' : 'Scan Broker'}
        </Button>
      </div>

      {broker.status === 'action_required' && (
        <DrawerSection title="Your verification is needed">
          <div className="rounded-xl bg-warn/6 p-4 ring-1 ring-warn/20 ring-inset">
            <p className="mb-3 leading-relaxed text-muted">{broker.actionRequiredReason}</p>
            <VerificationSteps steps={broker.actionRequiredSteps ?? []} />
            <div className="mt-4 border-t border-line pt-4">
              <VerificationForm broker={broker} />
            </div>
          </div>
        </DrawerSection>
      )}

      <EmailSubmissionSection broker={broker} />

      <DrawerSection title="Opt-out link & page monitor">
        <OptOutMonitorCard detail={detail} />
      </DrawerSection>

      {broker.instructionsMd && (
        <DrawerSection title="Step-by-Step Removal Instructions">
          <RemovalInstructions
            instructions={broker.instructionsMd}
            source={broker.registrySource}
            openUrl={(url) => void openUrl(url)}
          />
        </DrawerSection>
      )}

      <ExposedData broker={broker} />

      <DrawerSection title="Send Real Opt-Out Email (CCPA / GDPR)">
        <EmailOptOutCard detail={detail} />
      </DrawerSection>

      <DrawerSection title="CCPA / GDPR opt-out notice" action={<CopyButton text={optOutLetter} label="Copy notice" />}>
        <AliasReplyBadge contact={detail} className="mb-2.5" />
        <details className="group rounded-lg bg-card ring-1 ring-line ring-inset">
          <summary className="flex list-none items-center gap-2 px-3 py-2.5 text-xs text-muted hover:text-ink">
            <ChevronRight className="size-3.5 transition-transform group-open:rotate-90" aria-hidden />
            Generated from your protected profile
          </summary>
          <pre
            tabIndex={0}
            className="max-h-80 overflow-y-auto border-t border-line px-3.5 py-3 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted select-text"
          >
            {optOutLetter}
          </pre>
        </details>
      </DrawerSection>

      <DrawerSection title="Status and notes">
        <ManualEditor broker={broker} />
      </DrawerSection>

      <DrawerSection title="Audit timeline">
        <Timeline events={events} />
      </DrawerSection>
    </div>
  );
}

function Inspector({ brokerId, onClose }: { brokerId: string; onClose(): void }) {
  const { data, error, retry } = useLiveQuery(() => api.getBrokerDetail(brokerId), [brokerId]);
  return (
    <>
      <header className="flex items-center gap-3 px-5 pt-5 pb-4">
        <Monogram name={data?.broker.name ?? ''} className="size-10 text-sm" />
        <div className="min-w-0 flex-1">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <span className="truncate">{data?.broker.name ?? 'Broker'}</span>
            {data?.broker.isCustom && <Badge className="bg-accent/12 text-accent-soft ring-accent/30">Custom</Badge>}
          </h2>
          {data && (
            <a
              href={`https://${data.broker.domain}`}
              target="_blank"
              rel="noreferrer"
              title="Open in your browser"
              className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"
            >
              {data.broker.domain}
              <ExternalLink className="size-3" aria-hidden />
            </a>
          )}
        </div>
        <IconButton icon={X} label="Close" onClick={onClose} />
      </header>
      {data ? (
        <Detail detail={data} />
      ) : (
        <div className="px-5">
          <LoadState error={error} onRetry={retry} />
        </div>
      )}
    </>
  );
}

/** Opens for `inspectedBrokerId`, over whichever view is current. */
export function BrokerInspectorDrawer() {
  const { inspectedBrokerId, inspectBroker } = useApp();
  // Keeps the last broker on screen while the drawer slides out.
  const [shownId, setShownId] = useState(inspectedBrokerId);
  if (inspectedBrokerId && inspectedBrokerId !== shownId) setShownId(inspectedBrokerId);
  const close = () => inspectBroker(null);

  return (
    <SlideOverDrawer open={inspectedBrokerId !== null} onClose={close} label="Broker details">
      {shownId && <Inspector key={shownId} brokerId={shownId} onClose={close} />}
    </SlideOverDrawer>
  );
}
