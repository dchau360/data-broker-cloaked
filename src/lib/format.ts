import type {
  AliasCategory,
  AliasStatus,
  AutomationTier,
  BreachSeverity,
  BreachStatus,
  BrokerCategory,
  BrokerEventType,
  BrokerPriority,
  BrokerStatus,
  EmailSubmissionMethod,
  GuardSensitivity,
  LinkStatus,
  LiveCheckOutcome,
  OptOutMethod,
  RemovalTier,
  RiskLevel,
  ScanFrequency,
  SpamAction,
  SpamCategory,
} from '../../shared/types';

export interface LabelStyle {
  label: string;
  /** Tailwind classes for a badge. */
  badge: string;
}

const TONES = {
  protected: 'bg-protected/10 text-protected ring-protected/25',
  warn: 'bg-warn/10 text-warn ring-warn/25',
  danger: 'bg-danger/10 text-danger ring-danger/30',
  progress: 'bg-progress/10 text-progress ring-progress/25',
  queued: 'bg-queued/10 text-queued ring-queued/25',
  accent: 'bg-accent/12 text-accent-soft ring-accent/30',
  neutral: 'bg-white/5 text-muted ring-white/10',
} as const;

// ---------------------------------------------------------------- Brokers

export const CATEGORY_LABELS: Record<BrokerCategory, string> = {
  people_search: 'People Search',
  background_check: 'Background Check',
  marketing_adtech: 'Marketing & AdTech',
  financial_credit: 'Financial & Credit',
  public_records: 'Public Records',
  b2b_leadgen: 'B2B Lead Gen',
};

/** `dot` fills dots and bar segments. */
export const STATUS_STYLES: Record<BrokerStatus, LabelStyle & { dot: string }> = {
  unscanned: { label: 'Not Scanned', badge: `${TONES.neutral} opacity-80`, dot: 'ring-1 ring-faint ring-inset' },
  exposed: { label: 'Exposed', badge: TONES.danger, dot: 'bg-danger' },
  manual_check: { label: 'Needs Check', badge: TONES.accent, dot: 'bg-accent' },
  relisted: { label: 'Re-listed', badge: TONES.danger, dot: 'bg-[#fb7185]' },
  action_required: { label: 'Action Required', badge: TONES.warn, dot: 'bg-warn' },
  queued: { label: 'Queued', badge: TONES.queued, dot: 'bg-queued' },
  in_progress: { label: 'In Progress', badge: TONES.progress, dot: 'bg-progress' },
  removed: { label: 'Removed', badge: TONES.protected, dot: 'bg-protected' },
  skipped: { label: 'Skipped', badge: 'bg-white/8 text-ink/80 ring-white/15', dot: 'bg-muted' },
  clear: { label: 'Clear', badge: TONES.neutral, dot: 'bg-[#5b6278]' },
  defunct: { label: 'Defunct / Dead', badge: 'bg-white/3 text-faint ring-white/8', dot: 'bg-[#3d4356]' },
};

/** `text` colors the label. */
export const OUTCOME_STYLES: Record<LiveCheckOutcome, { label: string; text: string }> = {
  exposed: { label: 'Listing found', text: 'text-danger' },
  clear: { label: 'No match', text: 'text-protected' },
  blocked_bot_check: { label: 'Bot check, look yourself', text: 'text-warn' },
  no_public_search: { label: 'No automatic search', text: 'text-faint' },
  unreachable: { label: 'Did not load', text: 'text-warn' },
  user_verified: { label: 'Checked by you', text: 'text-accent-soft' },
};

export const RISK_STYLES: Record<RiskLevel, LabelStyle> = {
  high: { label: 'High', badge: TONES.danger },
  medium: { label: 'Medium', badge: TONES.warn },
  low: { label: 'Low', badge: TONES.neutral },
};

export const TIER_STYLES: Record<RemovalTier, LabelStyle & { short: string }> = {
  basic: { label: 'Basic Info Only', short: 'Basic Info', badge: TONES.protected },
  sensitive: { label: 'Requires Private Info', short: 'Private Info', badge: TONES.warn },
};

export const PRIORITY_STYLES: Record<BrokerPriority, LabelStyle> = {
  crucial: { label: 'Crucial', badge: TONES.danger },
  high: { label: 'High', badge: TONES.warn },
  standard: { label: 'Standard', badge: TONES.neutral },
};

export const AUTOMATION_LABELS: Record<AutomationTier, { label: string; hint: string }> = {
  auto: { label: 'Auto', hint: 'An email is enough' },
  assisted: { label: 'Assisted', hint: 'A form that the app can help you fill in' },
  guided: { label: 'Guided', hint: 'Steps that only you can do' },
};

/** `hint` says what the status means for the user. */
export const LINK_STYLES: Record<LinkStatus, LabelStyle & { hint: string }> = {
  unknown: { label: 'Unchecked', badge: TONES.neutral, hint: 'Nobody has checked this link yet.' },
  ok: { label: 'OK', badge: TONES.protected, hint: 'The page opens at the address on record.' },
  redirect: { label: 'Redirect', badge: TONES.progress, hint: 'The link leads to another address.' },
  broken: { label: 'Broken', badge: TONES.danger, hint: 'The page is gone or answers with an error.' },
  bot_blocked: {
    label: 'Bot Blocked',
    badge: TONES.warn,
    hint: 'The site only lets people in. The link usually works in a browser.',
  },
  unreachable: { label: 'Unreachable', badge: TONES.warn, hint: 'The site did not answer. Try again later.' },
};

export const METHOD_LABELS: Record<OptOutMethod, string> = {
  automated_form: 'Automated form',
  ccpa_email: 'CCPA email',
  suppression_api: 'Suppression API',
  manual_verification: 'Manual verification',
};

export const SUBMISSION_METHOD_STYLES: Record<EmailSubmissionMethod, { label: string; hint: string }> = {
  guided_form: { label: 'Form', hint: 'Submitted in the broker’s opt-out form' },
  mailto: { label: 'Mail', hint: 'Sent from your mail app' },
  smtp: { label: 'SMTP', hint: 'Sent through your mail server' },
  manual: { label: 'Manual', hint: 'Marked by hand' },
};

export const EVENT_DOTS: Record<BrokerEventType, string> = {
  exposure_detected: 'bg-danger',
  custom_added: 'bg-accent',
  removal_requested: 'bg-queued',
  broker_acknowledged: 'bg-progress',
  action_required: 'bg-warn',
  verification_completed: 'bg-progress',
  removal_confirmed: 'bg-protected',
  relisted: 'bg-danger',
  skipped_sharing: 'bg-faint',
  rescan_completed: 'bg-faint',
  manual_check_required: 'bg-accent',
  email_sent: 'bg-queued',
  status_changed: 'bg-accent',
  note_updated: 'bg-faint',
  page_changed: 'bg-warn',
};

export const FREQUENCY_LABELS: Record<ScanFrequency, string> = {
  weekly: 'Weekly',
  biweekly: 'Biweekly',
  monthly: 'Monthly',
};

// ---------------------------------------------------------------- Aliases, breaches, spam

export const ALIAS_CATEGORY_LABELS: Record<AliasCategory, string> = {
  shopping: 'Shopping',
  finance: 'Finance',
  social: 'Social',
  travel: 'Travel',
  health: 'Health',
  utilities: 'Utilities',
  other: 'Other',
};

export const ALIAS_STATUS_STYLES: Record<AliasStatus, LabelStyle & { dot: string }> = {
  active: { label: 'Active', badge: TONES.protected, dot: 'bg-protected' },
  muted: { label: 'Muted', badge: TONES.warn, dot: 'bg-warn' },
  burned: { label: 'Burned', badge: TONES.neutral, dot: 'bg-[#5b6278]' },
};

export const SEVERITY_STYLES: Record<BreachSeverity, LabelStyle> = {
  critical: { label: 'Critical', badge: TONES.danger },
  high: { label: 'High', badge: TONES.warn },
  medium: { label: 'Medium', badge: TONES.progress },
};

export const BREACH_STATUS_STYLES: Record<BreachStatus, LabelStyle & { dot: string }> = {
  unresolved: { label: 'Unresolved', badge: TONES.danger, dot: 'bg-danger' },
  in_remediation: { label: 'In Remediation', badge: TONES.progress, dot: 'bg-progress' },
  resolved: { label: 'Resolved', badge: TONES.protected, dot: 'bg-protected' },
};

export const SPAM_ACTION_STYLES: Record<SpamAction, LabelStyle & { dot: string }> = {
  blocked: { label: 'Blocked', badge: TONES.danger, dot: 'bg-danger' },
  screened: { label: 'Screened', badge: TONES.warn, dot: 'bg-warn' },
  allowed: { label: 'Allowed', badge: TONES.protected, dot: 'bg-protected' },
};

export const SENSITIVITY_LABELS: Record<GuardSensitivity, string> = {
  relaxed: 'Relaxed',
  balanced: 'Balanced',
  strict: 'Strict',
};

export const SPAM_CATEGORY_STYLES: Record<SpamCategory, LabelStyle> = {
  robocall: { label: 'Robocall', badge: TONES.warn },
  phishing: { label: 'Phishing', badge: TONES.danger },
  telemarketing: { label: 'Telemarketing', badge: TONES.queued },
  scam: { label: 'Scam', badge: TONES.danger },
  spoofed: { label: 'Spoofed', badge: TONES.warn },
  political: { label: 'Political', badge: TONES.progress },
  legitimate: { label: 'Legitimate', badge: TONES.protected },
};

// ---------------------------------------------------------------- Score

export function scoreTone(score: number): { label: string; bar: string; text: string; from: string; to: string } {
  if (score >= 75) {
    return { label: 'Well protected', bar: 'bg-protected', text: 'text-protected', from: '#34d399', to: '#10b981' };
  }
  if (score >= 50) {
    return { label: 'Partly protected', bar: 'bg-warn', text: 'text-warn', from: '#fbbf24', to: '#f59e0b' };
  }
  return { label: 'At risk', bar: 'bg-danger', text: 'text-danger', from: '#fb7185', to: '#f43f5e' };
}

// ---------------------------------------------------------------- Dates & counts

export const plural = (count: number, singular: string, pluralForm = `${singular}s`): string =>
  `${count.toLocaleString('en-US')} ${count === 1 ? singular : pluralForm}`;

/** "Dec 26", or "Dec 26, 2025" outside the current year. Accepts a timestamp or a plain YYYY-MM-DD date. */
export function formatDate(iso: string | null | undefined, fallback = '—'): string {
  if (!iso) return fallback;
  // A plain date would be read as midnight UTC, which is still the day before in the Americas.
  const date = new Date(iso.length === 10 ? `${iso}T00:00` : iso);
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }),
  });
}

export const formatDateTime = (iso: string): string =>
  new Date(iso).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });

const relative = new Intl.RelativeTimeFormat('en-US', { numeric: 'auto', style: 'short' });
const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['month', 30 * 86_400],
  ['week', 7 * 86_400],
  ['day', 86_400],
  ['hour', 3600],
  ['minute', 60],
];

/** "just now", "5 min. ago", "in 3 days". */
export function formatRelative(iso: string, now = Date.now()): string {
  const seconds = Math.round((Date.parse(iso) - now) / 1000);
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return relative.format(Math.trunc(seconds / size), unit);
  }
  return 'just now';
}
