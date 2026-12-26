import { ChevronDown, ShieldAlert } from 'lucide-react';
import { type ReactNode, useId, useState } from 'react';
import { cx } from '../../lib/cx';

type Variant = 'broker' | 'profile';
interface Rule {
  title: string;
  body: ReactNode;
}

const Strong = ({ children }: { children: ReactNode }) => <strong className="font-medium text-ink">{children}</strong>;

const RULES: Rule[] = [
  {
    title: 'Why SSN last 4 and IDs are risky',
    body: 'Banks, phone carriers and account recovery still check identity with name, date of birth, address and SSN last 4, and an SSN issued before mid-2011 can be partly reconstructed. Opt-out portals and support tickets can be breached.',
  },
  {
    title: 'People-search and marketing sites: don’t share',
    body: (
      <>
        Never give them your SSN last 4 or an unredacted government ID. Use <Strong>Skip (Don’t Share Private Info)</Strong>{' '}
        instead. If you still choose to do an ID check, black out the license number and photo.
      </>
    ),
  },
  {
    title: 'Credit and reporting bureaus (FCRA): official site only',
    body: 'Equifax, Experian, TransUnion, Innovis, ChexSystems and LexisNexis typically already hold your SSN from lenders. Enter sensitive details only by starting at their official .com homepage, never by email or through an unverified third-party link.',
  },
  {
    title: 'Never email an SSN or ID',
    body: 'Email is not end-to-end encrypted, and copies stay in both inboxes.',
  },
];

// Exported reports do say that these are on file, so the copy promises masked digits rather than no mention.
const PROFILE_RULE: Rule = {
  title: 'Saving them here is completely optional',
  body: (
    <>
      SSN last 4 and driver’s license details in your Protected Profile are stored only on this device. They are never put
      into opt-out letters, and their digits are always masked in exported reports.{' '}
      <Strong>If you don’t need them, leaving them blank is the safest choice.</Strong>
    </>
  ),
};

/** Rules of thumb for sharing an SSN or ID, one click away from where the user decides. */
export function PrivateInfoGuidance({
  variant,
  compact = false,
}: {
  variant: Variant;
  /** Drops the box, for use inside a header that has its own background. */
  compact?: boolean;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const panelId = useId();
  const rules = variant === 'profile' ? [PROFILE_RULE, ...RULES] : RULES;

  return (
    <div className={cx('@container', !compact && 'rounded-lg bg-white/3 ring-1 ring-line ring-inset')}>
      <button
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => setIsOpen((open) => !open)}
        className={cx(
          'flex items-center gap-2 rounded-lg text-left text-xs font-medium text-muted transition-colors hover:text-ink',
          compact ? 'py-0.5' : 'w-full px-3 py-2.5 hover:bg-white/3',
        )}
      >
        <ShieldAlert className="size-3.5 shrink-0 text-warn" aria-hidden />
        <span className={cx(!compact && 'flex-1')}>When is it safe to share private info?</span>
        <ChevronDown className={cx('size-3.5 shrink-0 transition-transform', isOpen && 'rotate-180')} aria-hidden />
      </button>
      <ul
        id={panelId}
        hidden={!isOpen}
        className={cx('grid gap-x-5 gap-y-2.5 text-xs leading-relaxed select-text @xl:grid-cols-2', compact ? 'pt-2' : 'px-3 pt-0.5 pb-3')}
      >
        {rules.map(({ title, body }) => (
          <li key={title}>
            <p className="font-semibold text-ink">{title}</p>
            <p className="mt-0.5 text-muted">{body}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
