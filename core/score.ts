/**
 * Privacy score: four 0-100 components, weighted and added up.
 *
 *   Broker removal (45)       Risk-weighted share of listings that are gone; pending requests earn partial credit.
 *                             Brokers the user chose to skip, that are defunct, that still need a manual check, or that
 *                             have not been scanned yet are left out, so they neither help nor hurt. If only manual checks are
 *                             left, this part is halfway: unknown. If nothing was ever scanned, it is 0.
 *   Breach remediation (25)   Severity-weighted share of remediation checklists that are complete.
 *   Alias hygiene (15)        70 for using aliases (full marks at 5 active), 30 for retiring aliases that attract spam.
 *   Spam protection (15)      Points per Call & Text Guard protection that is switched on.
 *
 * The score is 0 until the profile is set up, because nothing has been checked yet.
 */
import type {
  BreachSeverity,
  BrokerStatus,
  CallGuardSettings,
  CloakedAlias,
  DarkWebBreach,
  DataBroker,
  GuardSensitivity,
  ProtectedProfile,
  RiskLevel,
  ScoreBreakdown,
  ScoreComponent,
} from '../shared/types';
import { plural } from './util';

const RISK_WEIGHTS: Record<RiskLevel, number> = { high: 3, medium: 2, low: 1 };
const SEVERITY_WEIGHTS: Record<BreachSeverity, number> = { critical: 3, high: 2, medium: 1 };
const STATUS_CREDIT: Record<Exclude<BrokerStatus, 'skipped' | 'defunct' | 'manual_check' | 'unscanned'>, number> = {
  removed: 1,
  clear: 1,
  in_progress: 0.5,
  queued: 0.35,
  action_required: 0.2,
  relisted: 0,
  exposed: 0,
};
const SENSITIVITY_POINTS: Record<GuardSensitivity, number> = { strict: 10, balanced: 10, relaxed: 0 };

const TARGET_ACTIVE_ALIASES = 5;
/** Blocked messages after which an active alias counts as leaked. */
export const LEAKED_ALIAS_THRESHOLD = 20;

function component(score: number, weight: number, explanation: string): ScoreComponent {
  const rounded = Math.round(score);
  return { score: rounded, weight, points: Math.round(rounded * weight) / 100, explanation };
}

/** Average of `value` (0-1) weighted by `weight`, as 0-100. An empty list has nothing to fix: 100. */
function weightedAverage<T>(items: T[], weight: (item: T) => number, value: (item: T) => number): number {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  if (total === 0) return 100;
  return (100 * items.reduce((sum, item) => sum + weight(item) * value(item), 0)) / total;
}

type ScoredBroker = DataBroker & { status: keyof typeof STATUS_CREDIT };
const isScored = (broker: DataBroker): broker is ScoredBroker => broker.status in STATUS_CREDIT;

const NOT_SET_UP: ScoreBreakdown = {
  brokerRemoval: component(0, 45, 'Set up your Protected Profile, then run a scan to see which brokers list you'),
  breachRemediation: component(0, 25, 'Set up your Protected Profile to check for breaches'),
  aliasHygiene: component(0, 15, 'Set up your Protected Profile, then create aliases to use instead of your real details'),
  spamProtection: component(0, 15, 'Counted once your Protected Profile is set up'),
};

function brokerExplanation(
  scored: ScoredBroker[],
  { skipped, defunct, manual, unscanned }: Record<'skipped' | 'defunct' | 'manual' | 'unscanned', number>,
): string {
  const gone = scored.filter((b) => b.status === 'removed' || b.status === 'clear').length;
  return [
    scored.length
      ? `${gone} of ${plural(scored.length, 'broker')} no longer list you`
      : manual
        ? 'No broker has been confirmed either way yet'
        : unscanned
          ? 'Run an exposure scan to see which brokers list you'
          : 'No broker is counted',
    unscanned > 0 && (scored.length > 0 || manual > 0) && `${unscanned} not scanned yet and not counted`,
    manual > 0 && `${manual} awaiting manual check and not counted`,
    skipped > 0 && `${skipped} skipped by you and not counted`,
    defunct > 0 && `${defunct} defunct and not counted`,
  ]
    .filter(Boolean)
    .join('; ');
}

export function computePrivacyScore(input: {
  profile: ProtectedProfile;
  brokers: DataBroker[];
  aliases: CloakedAlias[];
  breaches: DarkWebBreach[];
  callGuard: CallGuardSettings;
}): { privacyScore: number; scoreBreakdown: ScoreBreakdown } {
  const { profile, brokers, aliases, breaches, callGuard } = input;
  if (!profile.isConfigured) return { privacyScore: 0, scoreBreakdown: NOT_SET_UP };

  const scoredBrokers = brokers.filter(isScored);
  const countOf = (status: BrokerStatus) => brokers.filter((b) => b.status === status).length;
  const left = {
    skipped: countOf('skipped'),
    defunct: countOf('defunct'),
    manual: countOf('manual_check'),
    unscanned: countOf('unscanned'),
  };
  /** What the broker part is worth while no broker counts. */
  const withoutScored = left.manual ? 50 : left.unscanned ? 0 : 100;

  const active = aliases.filter((a) => a.status === 'active');
  const leaked = active.filter((a) => a.blockedCount >= LEAKED_ALIAS_THRESHOLD);
  const usage = Math.min(active.length / TARGET_ACTIVE_ALIASES, 1);
  const cleanShare = active.length ? 1 - leaked.length / active.length : 0;

  const breachProgress = (b: DarkWebBreach) =>
    b.status === 'resolved'
      ? 1
      : b.checklist.length
        ? b.checklist.filter((item) => item.completed).length / b.checklist.length
        : 0;
  const resolved = breaches.filter((b) => b.status === 'resolved').length;

  const protections: [boolean, number][] = [
    [callGuard.callScreeningEnabled, 30],
    [callGuard.textFilterEnabled, 25],
    [callGuard.callScreeningEnabled && callGuard.blockNeighborSpoofing, 15],
    [callGuard.textFilterEnabled && callGuard.blockPhishingLinks, 15],
    [callGuard.callScreeningEnabled && callGuard.screenUnknownCallers, 5],
  ];
  const guardOn = callGuard.callScreeningEnabled || callGuard.textFilterEnabled;
  const guardScore =
    protections.reduce((sum, [on, points]) => sum + (on ? points : 0), 0) +
    (guardOn ? SENSITIVITY_POINTS[callGuard.sensitivity] : 0);

  const scoreBreakdown: ScoreBreakdown = {
    brokerRemoval: component(
      scoredBrokers.length
        ? weightedAverage(scoredBrokers, (b) => RISK_WEIGHTS[b.riskLevel], (b) => STATUS_CREDIT[b.status])
        : withoutScored,
      45,
      brokerExplanation(scoredBrokers, left),
    ),
    breachRemediation: component(
      weightedAverage(breaches, (b) => SEVERITY_WEIGHTS[b.severity], breachProgress),
      25,
      breaches.length
        ? `${resolved} of ${plural(breaches.length, 'breach', 'breaches')} resolved`
        : 'No breaches found',
    ),
    aliasHygiene: component(
      70 * usage + 30 * cleanShare,
      15,
      leaked.length
        ? `${plural(active.length, 'active alias', 'active aliases')}, ${leaked.length} attracting spam`
        : plural(active.length, 'active alias', 'active aliases'),
    ),
    spamProtection: component(
      guardScore,
      15,
      `${protections.filter(([on]) => on).length} of ${protections.length} protections on, ${callGuard.sensitivity} sensitivity`,
    ),
  };

  const privacyScore = Math.round(
    Object.values(scoreBreakdown).reduce((sum: number, c: ScoreComponent) => sum + c.points, 0),
  );
  return { privacyScore, scoreBreakdown };
}
