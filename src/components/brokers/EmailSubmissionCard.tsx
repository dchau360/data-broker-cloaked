import { Check, MailCheck } from 'lucide-react';
import { findSubmission, submissionProgress } from '../../../shared/email-submissions';
import type { DataBroker, EmailSubmission } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { BUSY, useActions } from '../../context/useActions';
import { cx } from '../../lib/cx';
import { SUBMISSION_METHOD_STYLES, formatDate, plural } from '../../lib/format';
import { Badge } from '../ui/Badges';
import { Button } from '../ui/Button';
import { DrawerSection } from '../ui/SlideOverDrawer';
import { TimeAgo } from '../ui/TimeAgo';

function EmailRow({ broker, email, submission, isOther }: { broker: DataBroker; email: string; submission?: EmailSubmission; isOther?: boolean }) {
  const { isBusy } = useApp();
  const { markEmailSubmitted, unmarkEmailSubmitted } = useActions();
  const busy = isBusy(BUSY.broker(broker.id));
  const method = submission && SUBMISSION_METHOD_STYLES[submission.method ?? 'guided_form'];

  return (
    <li className="flex min-h-12 items-center gap-2.5 px-3 py-2">
      <span
        className={cx('grid size-4.5 shrink-0 place-items-center rounded-full', submission && 'bg-protected/15 text-protected')}
        aria-hidden
      >
        {submission ? <Check className="size-3" /> : <span className="size-1.5 rounded-full bg-faint" />}
      </span>
      <div className="min-w-0 flex-1">
        <p className={cx('truncate text-[13px] select-text', submission ? 'font-medium' : 'text-muted')} title={email}>
          {email}
        </p>
        <p className="text-[11px] text-faint tabular-nums">
          {submission ? (
            <>
              <TimeAgo iso={submission.submittedAt} /> · {formatDate(submission.submittedAt)}
            </>
          ) : (
            'Not submitted yet'
          )}
          {isOther && ' · Not in your profile'}
        </p>
      </div>
      {method && (
        <span className="inline-flex shrink-0" title={method.hint}>
          <Badge className="bg-white/5 text-muted ring-white/10">{method.label}</Badge>
        </span>
      )}
      {submission ? (
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          aria-label={`Unmark ${email}`}
          title="Recorded by mistake? This takes it back."
          onClick={() => void unmarkEmailSubmitted(broker, email)}
        >
          Unmark
        </Button>
      ) : (
        <Button
          size="sm"
          icon={MailCheck}
          disabled={busy}
          aria-label={`Mark ${email} as sent`}
          title="Records that you submitted this address. Nothing is sent."
          onClick={() => void markEmailSubmitted(broker, email)}
        >
          Mark Sent
        </Button>
      )}
    </li>
  );
}

/** Which of the user's email addresses the broker was given, and when. Nothing while there is no address to track. */
export function EmailSubmissionSection({ broker }: { broker: DataBroker }) {
  const { profile } = useApp();
  const { emails, submittedCount, isComplete, others } = submissionProgress(profile?.emails ?? [], broker.submittedEmails);
  if (!emails.length && !others.length) return null;

  return (
    <DrawerSection
      title="Email Submission Tracking"
      action={
        <Badge className={isComplete ? 'bg-protected/12 text-protected ring-protected/30' : 'bg-white/5 text-muted ring-white/10'}>
          {isComplete && <Check className="size-3" aria-hidden />}
          <span className="tabular-nums">
            {emails.length ? `${submittedCount} / ${plural(emails.length, 'email')} submitted` : `${plural(others.length, 'email')} submitted`}
          </span>
        </Badge>
      }
    >
      <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-card">
        {emails.map((email) => (
          <EmailRow key={email} broker={broker} email={email} submission={findSubmission(broker.submittedEmails, email)} />
        ))}
        {others.map((submission) => (
          <EmailRow key={submission.email} broker={broker} email={submission.email} submission={submission} isOther />
        ))}
      </ul>
    </DrawerSection>
  );
}
