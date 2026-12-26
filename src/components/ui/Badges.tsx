import { Lock, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import type {
  AliasStatus,
  BreachSeverity,
  BreachStatus,
  BrokerCategory,
  BrokerPriority,
  BrokerStatus,
  DataBroker,
  LinkStatus,
  RemovalTier,
  RiskLevel,
  SpamAction,
  SpamCategory,
} from '../../../shared/types';
import { cx } from '../../lib/cx';
import {
  ALIAS_STATUS_STYLES,
  BREACH_STATUS_STYLES,
  CATEGORY_LABELS,
  LINK_STYLES,
  type LabelStyle,
  PRIORITY_STYLES,
  RISK_STYLES,
  SEVERITY_STYLES,
  SPAM_ACTION_STYLES,
  SPAM_CATEGORY_STYLES,
  STATUS_STYLES,
  TIER_STYLES,
} from '../../lib/format';

export function Badge({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset',
        className,
      )}
    >
      {children}
    </span>
  );
}

function DotBadge({ style: { label, badge, dot } }: { style: LabelStyle & { dot: string } }) {
  return (
    <Badge className={badge}>
      <span className={cx('size-1.5 rounded-full', dot)} />
      {label}
    </Badge>
  );
}

export const BrokerStatusBadge = ({ status }: { status: BrokerStatus }) => <DotBadge style={STATUS_STYLES[status]} />;
export const AliasStatusBadge = ({ status }: { status: AliasStatus }) => <DotBadge style={ALIAS_STATUS_STYLES[status]} />;
export const BreachStatusBadge = ({ status }: { status: BreachStatus }) => (
  <DotBadge style={BREACH_STATUS_STYLES[status]} />
);
export const SpamActionBadge = ({ action }: { action: SpamAction }) => <DotBadge style={SPAM_ACTION_STYLES[action]} />;

export function RiskBadge({ risk, suffix }: { risk: RiskLevel; suffix?: string }) {
  const { label, badge } = RISK_STYLES[risk];
  return (
    <Badge className={badge}>
      {label}
      {suffix && ` ${suffix}`}
    </Badge>
  );
}

export function PriorityBadge({ priority, suffix }: { priority: BrokerPriority; suffix?: string }) {
  const { label, badge } = PRIORITY_STYLES[priority];
  return (
    <Badge className={badge}>
      {label}
      {suffix && ` ${suffix}`}
    </Badge>
  );
}

export function LinkStatusBadge({ status }: { status: LinkStatus }) {
  const { label, badge, hint } = LINK_STYLES[status];
  return (
    <span className="inline-flex shrink-0" title={hint}>
      <Badge className={badge}>{label}</Badge>
    </span>
  );
}

/** `short` fits table rows; the full label is then its tooltip. */
export function TierBadge({ tier, short = false }: { tier: RemovalTier; short?: boolean }) {
  const { label, short: shortLabel, badge } = TIER_STYLES[tier];
  const Icon = tier === 'basic' ? ShieldCheck : Lock;
  return (
    <span className="inline-flex shrink-0" title={short ? label : undefined}>
      <Badge className={badge}>
        <Icon className="size-3" aria-hidden />
        {short ? shortLabel : label}
      </Badge>
    </span>
  );
}

const ASKS_MORE = 'Asks for more sensitive information than its listing exposes';

/** Marks a broker that asks for more than it shows; nothing for the others. */
export const AsksMoreIcon = ({ broker }: { broker: DataBroker }) =>
  broker.asksMoreThanExposed && (
    <span role="img" aria-label={ASKS_MORE} title={ASKS_MORE} className="inline-flex shrink-0 text-warn">
      <TriangleAlert className="size-3.5" aria-hidden />
    </span>
  );

export function CategoryBadge({ category }: { category: BrokerCategory }) {
  return <Badge className="bg-white/5 text-muted ring-white/10">{CATEGORY_LABELS[category]}</Badge>;
}

export function SeverityBadge({ severity }: { severity: BreachSeverity }) {
  const { label, badge } = SEVERITY_STYLES[severity];
  return <Badge className={badge}>{label}</Badge>;
}

export function SpamCategoryBadge({ category }: { category: SpamCategory }) {
  const { label, badge } = SPAM_CATEGORY_STYLES[category];
  return <Badge className={badge}>{label}</Badge>;
}
