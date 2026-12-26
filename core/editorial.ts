/**
 * How urgent a broker is, how much of its opt-out can be automated, and when to look at it again. The registry says
 * so for its brokers; the others get defaults from what is known about them.
 */
import type { AutomationTier, BrokerCategory, BrokerPriority, DataBroker, OptOutMethod, RiskLevel } from '../shared/types';
import { addDays } from './util';

/** Brokers tend to buy fresh data every quarter, so a removed listing is worth another look by then. */
export const DEFAULT_READD_DAYS = 90;

/** `crucial` is a judgment that only the registry's editors make. */
export const defaultPriority = (riskLevel: RiskLevel): BrokerPriority => (riskLevel === 'high' ? 'high' : 'standard');

const TIER_BY_METHOD: Record<OptOutMethod, AutomationTier> = {
  ccpa_email: 'auto',
  automated_form: 'assisted',
  suppression_api: 'assisted',
  manual_verification: 'guided',
};
export const defaultAutomationTier = (method: OptOutMethod): AutomationTier => TIER_BY_METHOD[method];

const CA_LAW = /ccpa|cpra|delete act/i;
const CA_DROP_CATEGORIES = new Set<BrokerCategory>([
  'people_search',
  'background_check',
  'marketing_adtech',
  'b2b_leadgen',
  'public_records',
]);

/**
 * True for the kind of company that California's Delete Act covers, so that one request at `CA_DROP_URL` should
 * reach it. Says nothing about whether the company has registered with the state.
 */
export const isCaDropEligible = (category: BrokerCategory, legalBasis: string[] = []): boolean =>
  legalBasis.some((law) => CA_LAW.test(law)) || CA_DROP_CATEGORIES.has(category);

export const editorialDefaults = ({
  category,
  riskLevel,
  optOutMethod,
}: Pick<DataBroker, 'category' | 'riskLevel' | 'optOutMethod'>) => ({
  priority: defaultPriority(riskLevel),
  automationTier: defaultAutomationTier(optOutMethod),
  readdDays: DEFAULT_READD_DAYS,
  caDropEligible: isCaDropEligible(category),
});

/** When a removed listing should be checked again. Undefined for any other status. */
export const nextRecheckDueAt = ({
  status,
  removedAt,
  readdDays,
}: Pick<DataBroker, 'status' | 'removedAt' | 'readdDays'>): string | undefined =>
  status === 'removed' && removedAt ? addDays(new Date(removedAt), readdDays).toISOString() : undefined;
