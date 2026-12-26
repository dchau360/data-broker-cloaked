import {
  ArrowLeft,
  ArrowRight,
  Ban,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  ClipboardCopy,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  Info,
  LoaderCircle,
  ListOrdered,
  ListChecks,
  LockKeyhole,
  type LucideIcon,
  MailCheck,
  RefreshCw,
  RotateCw,
  ShieldCheck,
  TriangleAlert,
  WandSparkles,
} from 'lucide-react';
import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { findSubmission, submissionProgress } from '../../../shared/email-submissions';
import {
  type GuidedAction,
  type GuidedMode,
  type GuidedNotice,
  type GuidedQueue,
  type GuidedState,
  type GuidedVerdict,
  isAdvancing,
} from '../../../shared/guided';
import { cx } from '../../lib/cx';
import { formatDateTime } from '../../lib/format';
import { ExposedDetailsChecklist } from '../brokers/ExposedDetailsChecklist';
import { RemovalInstructions, countSteps } from '../brokers/RemovalInstructions';
import { BrokerStatusBadge, TierBadge } from '../ui/Badges';
import { Button, IconButton } from '../ui/Button';

const NOTICE_MS = 7000;
const COPIED_MS = 1800;

/** `wideLabel` is left out of narrow windows, where the notices need the room. */
const VERDICTS: { verdict: GuidedVerdict; label: string; wideLabel?: string; icon: LucideIcon; title: string; className: string }[] = [
  {
    verdict: 'exposed',
    label: 'Mark Exposed',
    icon: Eye,
    title: 'You see your data on this site',
    className: 'text-danger! ring-danger/30!',
  },
  {
    verdict: 'clear',
    label: 'Mark Clear',
    icon: ShieldCheck,
    title: 'You searched and found no listing',
    className: 'text-protected! ring-protected/30!',
  },
  {
    verdict: 'in_progress',
    label: 'Opt-Out Sent',
    icon: MailCheck,
    title: 'You submitted an opt-out request on this site',
    className: 'text-progress! ring-progress/30!',
  },
  {
    verdict: 'skipped',
    label: 'Skip',
    wideLabel: ' (Don’t Share)',
    icon: EyeOff,
    title: 'You decided not to share private info with this broker',
    className: '',
  },
  {
    verdict: 'defunct',
    label: 'Defunct',
    icon: Ban,
    title: 'This site is gone, parked or for sale',
    className: 'text-muted!',
  },
];

const NOTICE_STYLES: Record<GuidedNotice['tone'], { icon: LucideIcon; className: string }> = {
  success: { icon: CircleCheck, className: 'bg-protected/12 text-protected ring-protected/30' },
  info: { icon: Info, className: 'bg-accent/12 text-accent-soft ring-accent/30' },
  error: { icon: CircleAlert, className: 'bg-danger/12 text-danger ring-danger/30' },
};

function NoticePill({ notice: { tone, text, detail } }: { notice: GuidedNotice }) {
  const { icon: Icon, className } = NOTICE_STYLES[tone];
  return (
    <span title={detail ? `${text}\n${detail}` : text} className={cx('flex min-h-7 min-w-0 animate-fade-in items-center gap-1.5 rounded-lg px-2.5 py-0.5 text-[11px] leading-tight font-medium ring-1 ring-inset', className)}>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      <span className="line-clamp-2">{text}</span>
    </span>
  );
}

/** Copies through the main process, so it needs no clipboard permission and works while the page has the focus. */
function CopyUrlButton({ url }: { url: string }) {
  const [result, setResult] = useState<{ copied: boolean } | null>(null);
  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), COPIED_MS);
    return () => clearTimeout(timer);
  }, [result]);
  // "Copied" is about the previous address once the page has moved on.
  useEffect(() => setResult(null), [url]);

  const copy = async () => {
    try {
      setResult(await window.guided.copyUrl());
    } catch {
      setResult({ copied: false });
    }
  };

  const feedback = result && (result.copied ? 'Copied' : 'Could not copy');
  const color = result?.copied ? 'text-protected!' : 'text-danger!';
  return (
    <>
      <span role="status" className={cx('shrink-0 text-[11px] font-medium', color, !feedback && 'sr-only')}>
        {feedback}
      </span>
      <IconButton
        icon={result ? (result.copied ? Check : CircleAlert) : Copy}
        label="Copy URL"
        className={cx('size-6! rounded-md!', result && color)}
        onClick={() => void copy()}
      />
    </>
  );
}

function AddressBar({ state: { url, isLoading, loadError } }: { state: GuidedState }) {
  const isSecure = url.startsWith('https:');
  const Icon = isLoading ? LoaderCircle : loadError || !isSecure ? CircleAlert : LockKeyhole;
  return (
    <div className="flex h-7.5 min-w-0 flex-1 items-center gap-2 rounded-lg bg-app/70 pr-1 pl-3 ring-1 ring-line-strong ring-inset focus-within:ring-accent">
      <Icon
        className={cx('size-3.5 shrink-0', isLoading ? 'animate-spin text-accent-soft' : loadError || !isSecure ? 'text-warn' : 'text-faint')}
        aria-hidden
      />
      {loadError && <span className="shrink-0 text-xs font-medium text-warn">Did not load ({loadError})</span>}
      <input
        readOnly
        value={url}
        title={url}
        aria-label="Address"
        spellCheck={false}
        // A plain click selects the whole address, as in a browser. Dragging still selects a part of it.
        onClick={({ currentTarget: input }) => input.selectionStart === input.selectionEnd && input.select()}
        className="h-full min-w-0 flex-1 cursor-text truncate bg-transparent text-xs text-muted outline-none! select-text focus:text-ink"
      />
      <CopyUrlButton url={url} />
    </div>
  );
}

const isSameUrl = (a: string, b: string) => URL.canParse(a) && URL.canParse(b) && new URL(a).href === new URL(b).href;

/** Goes from the broker's search page to its opt-out page and back. Nothing if there is only one of them. */
function PageSwitcher({ state, openPage }: { state: GuidedState; openPage(page: GuidedMode): void }) {
  const { hasPublicSearch, lookupUrl, optOutUrl, isOptOutHomepage } = state;
  if (!hasPublicSearch || isSameUrl(lookupUrl, optOutUrl)) return null;
  const pages: { page: GuidedMode; label: string; title: string }[] = [
    { page: 'lookup', label: 'Search Page', title: `Check your listing first\n${lookupUrl}` },
    {
      page: 'opt_out',
      label: isOptOutHomepage ? 'Homepage' : 'Opt-Out Form',
      title: isOptOutHomepage ? `Find the privacy link in the site’s own footer\n${optOutUrl}` : optOutUrl,
    },
  ];
  return (
    <div role="group" aria-label="Broker page" className="flex h-7.5 shrink-0 items-center gap-0.5 rounded-lg bg-app/70 p-0.5 ring-1 ring-line-strong ring-inset">
      {pages.map(({ page, label, title }) => (
        <button
          key={page}
          type="button"
          title={title}
          aria-pressed={state.page === page}
          onClick={() => openPage(page)}
          className={cx(
            'h-full rounded-md px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
            state.page === page ? 'bg-white/12 text-ink' : 'text-muted hover:text-ink',
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** Where the user is in the queue, and the way to its other brokers. */
function QueuePill({ queue, disabled, run }: { queue: GuidedQueue; disabled: boolean; run(action: GuidedAction): void }) {
  const { index, total, completedCount, done } = queue;
  const Icon = done ? CircleCheck : ListChecks;
  const buttonClass = 'size-6! rounded-md! disabled:opacity-35';
  return (
    <div
      role="group"
      aria-label="Basic opt-out queue"
      title={`Basic opt-out queue: ${completedCount} of ${total} processed`}
      className={cx(
        'flex h-7.5 shrink-0 items-center gap-0.5 rounded-lg px-0.5 text-xs font-semibold whitespace-nowrap tabular-nums ring-1 ring-inset',
        done ? 'bg-protected/12 text-protected ring-protected/30' : 'bg-accent/15 text-accent-soft ring-accent/40',
      )}
    >
      <IconButton
        icon={ChevronLeft}
        label="Previous broker in the queue"
        disabled={disabled || index === 0}
        className={buttonClass}
        onClick={() => run({ type: 'queue_prev' })}
      />
      <Icon className="size-3.5" aria-hidden />
      <span className="px-0.5">
        {index + 1} / {total}
      </span>
      <IconButton
        icon={ChevronRight}
        label="Next broker in the queue"
        disabled={disabled || index === total - 1}
        className={buttonClass}
        onClick={() => run({ type: 'queue_next' })}
      />
    </div>
  );
}

/** On buttons that also move on to the next broker of the queue. */
const AdvanceArrow = () => (
  <span className="opacity-60" aria-hidden>
    {' →'}
  </span>
);

/** Offers to mark the broker once its address has led to a domain marketplace or parking service. */
function ParkedAlert({
  warning,
  disabled,
  advances,
  markDefunct,
}: {
  warning: string;
  disabled: boolean;
  advances: boolean;
  markDefunct(): void;
}) {
  return (
    <div role="alert" className="flex h-9 items-center gap-2 border-t border-warn/30 bg-warn/12 px-3.5 text-xs text-warn">
      <TriangleAlert className="size-3.5 shrink-0" aria-hidden />
      <p className="min-w-0 truncate" title={warning}>
        {warning} Mark this broker <strong className="font-semibold">Defunct</strong>?
      </p>
      <Button size="sm" variant="warn" icon={Ban} disabled={disabled} className="h-6.5! shrink-0" onClick={markDefunct}>
        <span>
          Mark Defunct
          {advances && <AdvanceArrow />}
        </span>
      </Button>
    </div>
  );
}

/**
 * For users with several email addresses, who submit the form once for each: which one is next, and which are done.
 * Choosing one enters it into the form as well.
 */
function EmailRow({
  state,
  disabled,
  run,
  children,
}: {
  state: GuidedState;
  disabled: boolean;
  run(action: GuidedAction): void;
  children: ReactNode;
}) {
  const { profileEmails, activeEmail, submittedEmails, brokerName } = state;
  const { submittedCount, isComplete } = submissionProgress(profileEmails, submittedEmails);
  const isActiveSubmitted = activeEmail !== null && findSubmission(submittedEmails, activeEmail) !== undefined;
  return (
    <div role="group" aria-label="Email to submit" className="flex h-9 items-center gap-1.5 border-t border-line bg-app/40 px-3.5 text-xs">
      <label htmlFor="guided-email" className="mr-0.5 shrink-0 text-faint">
        Submitting as
      </label>
      <span className="relative inline-flex w-64 min-w-0">
        <select
          id="guided-email"
          value={activeEmail ?? ''}
          disabled={disabled}
          title="Fills this address into the email fields of the page. ✓ marks those already submitted to this broker."
          onChange={(event) => run({ type: 'select_email', email: event.target.value })}
          className={cx(
            'h-6.5 w-full appearance-none truncate rounded-lg bg-app/70 pr-7 pl-2.5 text-xs font-medium ring-1 ring-line-strong ring-inset hover:ring-white/20 focus:ring-accent focus:outline-none',
            isActiveSubmitted ? 'text-protected' : 'text-ink',
          )}
        >
          {profileEmails.map((email) => (
            <option key={email} value={email} className="bg-card text-ink">
              {findSubmission(submittedEmails, email) ? `✓ ${email}` : email}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1.5 right-2 size-3.5 text-faint" aria-hidden />
      </span>
      <Button
        size="sm"
        icon={RefreshCw}
        disabled={disabled || !activeEmail}
        title="Replaces the address in the email fields of the page with this one. Changes nothing else."
        className="h-6.5!"
        onClick={() => activeEmail && run({ type: 'select_email', email: activeEmail })}
      >
        Re-fill Email
      </Button>
      <Button
        size="sm"
        icon={MailCheck}
        disabled={disabled || !activeEmail}
        title={`Records that you submitted ${activeEmail} to ${brokerName}, and moves on to your next email. Stays on this broker.`}
        className="h-6.5! text-progress! ring-progress/30!"
        // The second click of a double-click would record the next address.
        onClick={(event) => event.detail < 2 && run({ type: 'log_email_submitted' })}
      >
        Log Email
      </Button>
      <span className={cx('ml-1 flex shrink-0 items-center gap-1 tabular-nums', isComplete ? 'font-medium text-protected' : 'text-faint')}>
        {isComplete && <CircleCheck className="size-3.5" aria-hidden />}
        {submittedCount} / {profileEmails.length} submitted
      </span>
      {children}
    </div>
  );
}

/** For users with one email address, once it was submitted. */
const EmailSubmittedPill = ({ state: { submittedEmails, activeEmail, queue } }: { state: GuidedState }) => {
  const submission = activeEmail === null ? undefined : findSubmission(submittedEmails, activeEmail);
  if (!submission) return null;
  return (
    <span
      title={`${submission.email} was submitted on ${formatDateTime(submission.submittedAt)}`}
      className="inline-flex shrink-0 items-center gap-1 rounded-full bg-protected/12 px-2 py-0.5 text-[11px] font-medium whitespace-nowrap text-protected ring-1 ring-protected/30 ring-inset"
    >
      <Check className="size-3" aria-hidden />
      <span>
        Email<span className={cx(queue && 'hidden min-[1260px]:inline')}> submitted</span>
      </span>
    </span>
  );
};

/** Leaves the broker's page its minimum height, so that it does not cover the end of a panel. By the number of rows below the header. */
const PANEL_HEIGHTS = [
  'max-h-[min(20rem,45vh,calc(100vh-264px))]',
  'max-h-[min(20rem,45vh,calc(100vh-300px))]',
  'max-h-[min(20rem,45vh,calc(100vh-336px))]',
];

/** How to opt out, above the broker's page. Links open in that page. */
function StepsPanel({ state, heightClass, run }: { state: GuidedState; heightClass?: string; run(action: GuidedAction): void }) {
  const { brokerId, brokerName, instructionsMd, registrySource, privacyEmail, trustWarning } = state;
  return (
    <section
      key={brokerId}
      id="guided-steps"
      aria-label={`How to opt out of ${brokerName}`}
      tabIndex={0}
      className={cx(
        'space-y-2.5 overflow-y-auto border-t border-line bg-app/40 px-3.5 py-3 -outline-offset-2!',
        heightClass,
      )}
    >
      {trustWarning && (
        <p className="flex items-start gap-2 rounded-lg bg-warn/10 px-3 py-2 text-xs leading-relaxed text-warn ring-1 ring-warn/30 ring-inset">
          <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          <span className="min-w-0 break-words select-text">{trustWarning}</span>
        </p>
      )}
      {instructionsMd && (
        <RemovalInstructions
          instructions={instructionsMd}
          source={registrySource}
          openUrl={(url) => run({ type: 'open_url', url })}
        />
      )}
      {privacyEmail && (
        <p className="flex items-center gap-1.5 text-xs text-muted">
          {instructionsMd ? 'If the form does not work, email' : 'No steps are on record. You can opt out by email:'}
          <span className="font-medium text-ink select-text">{privacyEmail}</span>
          <IconButton icon={Copy} label="Copy privacy email" className="size-6! rounded-md!" onClick={() => run({ type: 'copy_email' })} />
        </p>
      )}
    </section>
  );
}

/** The top of the guided browser window. The broker's page is a separate view below it. */
export function GuidedToolbar() {
  const [state, setState] = useState<GuidedState>();
  const [notice, setNotice] = useState<GuidedNotice | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  /** One at a time, as the broker's page needs the room. */
  const [openPanel, setOpenPanel] = useState<'steps' | 'exposed' | null>(null);
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    let isCurrent = true;
    const unsubscribe = window.guided.onState((next) => {
      isCurrent = false;
      setState(next);
    });
    // Only until the first update, which is newer than this answer.
    window.guided.getState().then(
      (initial) => isCurrent && setState(initial),
      () => {},
    );
    return () => {
      isCurrent = false;
      unsubscribe();
    };
  }, []);
  const showNotice = useCallback((next: GuidedNotice) => {
    setNotice(next);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), NOTICE_MS);
  }, []);
  useEffect(() => window.guided.onNotice(showNotice), [showNotice]);
  // The broker's page begins where the toolbar ends, with or without a panel.
  const reportHeight = useCallback((root: HTMLDivElement) => {
    const observer = new ResizeObserver(() => {
      window.guided.setToolbarHeight(Math.ceil(root.getBoundingClientRect().height)).catch(() => {});
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);
  const brokerId = state?.brokerId;
  useEffect(() => {
    // Unless it is about how the user got here.
    setNotice((shown) => (shown?.brokerId === brokerId ? shown : null));
    // What was ticked is about the previous broker.
    setOpenPanel((panel) => (panel === 'exposed' ? null : panel));
  }, [brokerId]);

  if (!state) return <div className="h-[104px] border-b border-line-strong bg-chrome" />;

  const togglePanel = (panel: 'steps' | 'exposed') => setOpenPanel(openPanel === panel ? null : panel);

  const run = async (action: GuidedAction) => {
    setIsRunning(true);
    try {
      const result = await window.guided.run(state.brokerId, action);
      if (action.type === 'verdict' && result?.tone === 'success') {
        setOpenPanel((panel) => (panel === 'exposed' ? null : panel));
      }
      if (result) showNotice(result);
    } finally {
      setIsRunning(false);
    }
  };

  const stepCount = state.instructionsMd ? countSteps(state.instructionsMd) : 0;
  const hasSteps = Boolean(state.instructionsMd || state.privacyEmail);
  const isStepsOpen = hasSteps && openPanel === 'steps';
  const isChecklistOpen = openPanel === 'exposed';
  const isListed = state.status === 'exposed' || state.status === 'relisted';
  const advances = state.queue !== undefined && !state.queue.done;
  const parkedWarning = state.status === 'defunct' ? undefined : state.parkedWarning;
  const hasEmailRow = state.profileEmails.length > 1;
  // The row for the emails has more room for it than the one with the buttons.
  const noticeArea = (
    <div role="status" className="ml-auto flex min-w-0 pl-1">
      {notice && <NoticePill notice={notice} />}
    </div>
  );
  const panelHeight = PANEL_HEIGHTS[Number(parkedWarning !== undefined) + Number(hasEmailRow)];

  return (
    <div ref={reportHeight} className="border-b border-line-strong bg-chrome">
      <header className="flex h-[103px] flex-col justify-center gap-2.5 px-3.5">
        <div className="flex items-center gap-2">
          {state.queue && <QueuePill queue={state.queue} disabled={isRunning} run={(action) => void run(action)} />}
          <h1
            className={cx('truncate text-sm font-semibold', state.queue ? 'max-w-36 min-[1260px]:max-w-52' : 'max-w-52')}
            title={state.brokerName}
          >
            {state.brokerName}
          </h1>
          <span className="shrink-0" title={`Asks for: ${state.requiredInfoToRemove.join(', ')}`}>
            <TierBadge tier={state.removalTier} />
          </span>
          <span className="shrink-0">
            <BrokerStatusBadge status={state.status} />
          </span>
          {!hasEmailRow && <EmailSubmittedPill state={state} />}
          <div className="ml-1 flex">
            <IconButton icon={ArrowLeft} label="Back" disabled={!state.canGoBack} className="disabled:opacity-35" onClick={() => void run({ type: 'back' })} />
            <IconButton icon={ArrowRight} label="Forward" disabled={!state.canGoForward} className="disabled:opacity-35" onClick={() => void run({ type: 'forward' })} />
            <IconButton icon={RotateCw} label="Reload" onClick={() => void run({ type: 'reload' })} />
          </div>
          <PageSwitcher state={state} openPage={(page) => void run({ type: 'open_page', page })} />
          <AddressBar state={state} />
          <Button size="sm" className="h-7.5" title="Open in Default Browser" onClick={() => void run({ type: 'open_external' })}>
            <span>
              Open<span className={cx(state.queue && 'hidden min-[1260px]:inline')}> in Default Browser</span>
            </span>
            <ExternalLink className="size-3" aria-hidden />
          </Button>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="primary"
            icon={WandSparkles}
            disabled={isRunning}
            title="Fills in your name, email, phone and address, with state and country, and picks “Delete” as the type of request. Never your SSN, driver’s license or date of birth."
            onClick={() => void run({ type: 'auto_fill' })}
          >
            Auto-Fill Basic Info
          </Button>
          <Button
            size="sm"
            icon={ClipboardCopy}
            disabled={isRunning}
            title="Copies the CCPA / GDPR request written for this broker"
            onClick={() => void run({ type: 'copy_letter' })}
          >
            <span>
              Copy <span className="hidden min-[1260px]:inline">Opt-Out </span>Letter
            </span>
          </Button>
          <Button
            size="sm"
            icon={ListOrdered}
            disabled={!hasSteps}
            aria-expanded={isStepsOpen}
            aria-controls="guided-steps"
            title={hasSteps ? 'How to opt out of this broker, step by step' : 'No steps are on record for this broker'}
            className={cx(isStepsOpen && 'bg-accent/15! text-accent-soft! ring-accent/40!')}
            onClick={() => togglePanel('steps')}
          >
            Steps
            {state.instructionsMd && (
              <span className="grid h-4 min-w-4 place-items-center rounded-full bg-accent-fill px-1 text-[10px] font-semibold text-white tabular-nums">
                {stepCount || <span className="size-1.5 rounded-full bg-white" />}
              </span>
            )}
          </Button>
          <span className="mx-1 h-5 w-px bg-line-strong" aria-hidden />
          <div className="flex gap-1.5" role="group" aria-label="Record what you found">
            {VERDICTS.map(({ verdict, label, wideLabel, icon, title, className }) => (
              <Button
                key={verdict}
                size="sm"
                icon={icon}
                title={[
                  title,
                  verdict === 'in_progress' && state.activeEmail && `Also records ${state.activeEmail} as submitted`,
                  advances && isAdvancing(verdict) && 'Saves it and opens the next broker in the queue',
                ]
                  .filter(Boolean)
                  .join('. ')}
                disabled={isRunning}
                className={cx(className, verdict === 'exposed' && isChecklistOpen && 'bg-danger/15!')}
                {...(verdict === 'exposed'
                  ? {
                      'aria-expanded': isChecklistOpen,
                      'aria-controls': 'guided-exposed',
                      onClick: () => togglePanel('exposed'),
                    }
                  : { onClick: () => void run({ type: 'verdict', verdict }) })}
              >
                <span>
                  {label}
                  {wideLabel && <span className="hidden min-[1260px]:inline">{wideLabel}</span>}
                  {advances && isAdvancing(verdict) && <AdvanceArrow />}
                </span>
              </Button>
            ))}
          </div>
          {!hasEmailRow && noticeArea}
        </div>
      </header>
      {hasEmailRow && (
        <EmailRow state={state} disabled={isRunning} run={(action) => void run(action)}>
          {noticeArea}
        </EmailRow>
      )}
      {parkedWarning && (
        <ParkedAlert
          warning={parkedWarning}
          disabled={isRunning}
          advances={advances}
          markDefunct={() => void run({ type: 'verdict', verdict: 'defunct' })}
        />
      )}
      {isStepsOpen && (
        <StepsPanel state={state} heightClass={panelHeight} run={(action) => void run(action)} />
      )}
      {isChecklistOpen && (
        <ExposedDetailsChecklist
          key={state.brokerId}
          id="guided-exposed"
          profile={state.profile}
          listing={state}
          isEditing={isListed}
          busy={isRunning}
          onSave={(details) => void run({ type: 'verdict', verdict: 'exposed', ...details })}
          secondary={
            isListed
              ? { label: 'Cancel', onClick: () => setOpenPanel(null) }
              : { label: 'Quick Mark Exposed', onClick: () => void run({ type: 'verdict', verdict: 'exposed' }) }
          }
          className={cx('border-t border-line bg-app/40 px-3.5 py-3', panelHeight)}
        />
      )}
    </div>
  );
}
