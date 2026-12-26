import {
  BROKER_PRIORITIES,
  type BrokerStatus,
  type DataBroker,
  REMOVAL_TIERS,
  RISK_LEVELS,
} from '../../shared/types';
import { CATEGORY_LABELS } from './format';

export const BROKER_SORT_KEYS = ['status', 'name', 'priority', 'risk', 'tier', 'category', 'lastScanned', 'readdDays'] as const;
export type BrokerSortKey = (typeof BROKER_SORT_KEYS)[number];
export type SortDirection = 'asc' | 'desc';

export interface BrokerSort {
  key: BrokerSortKey;
  direction: SortDirection;
}

/** What needs the user's attention comes first. */
const STATUS_ORDER: BrokerStatus[] = [
  'exposed',
  'relisted',
  'action_required',
  'manual_check',
  'in_progress',
  'queued',
  'unscanned',
  'skipped',
  'removed',
  'clear',
  'defunct',
];

type Compare = (a: DataBroker, b: DataBroker) => number;

const collator = new Intl.Collator('en', { sensitivity: 'base', numeric: true });
const byName: Compare = (a, b) => collator.compare(a.name, b.name) || collator.compare(a.id, b.id);

/** For lists that start with the greatest value, so that `asc` is from the least to the greatest. */
const byRank = <T>(order: readonly T[], a: T, b: T) => order.indexOf(b) - order.indexOf(a);
const byRisk: Compare = (a, b) => byRank(RISK_LEVELS, a.riskLevel, b.riskLevel);
/** A broker that was never scanned counts as scanned before all others. */
const scannedAt = (broker: DataBroker) => Date.parse(broker.lastScannedAt) || 0;

/** Each one compares in `asc` order. */
const COMPARE: Record<BrokerSortKey, Compare> = {
  name: byName,
  priority: (a, b) => byRank(BROKER_PRIORITIES, a.priority, b.priority) || byRisk(a, b),
  risk: byRisk,
  // From the least to the most that a broker asks for.
  tier: (a, b) =>
    REMOVAL_TIERS.indexOf(a.removalTier) - REMOVAL_TIERS.indexOf(b.removalTier) ||
    Number(a.asksMoreThanExposed) - Number(b.asksMoreThanExposed),
  status: (a, b) => byRank(STATUS_ORDER, a.status, b.status),
  category: (a, b) => collator.compare(CATEGORY_LABELS[a.category], CATEGORY_LABELS[b.category]),
  lastScanned: (a, b) => scannedAt(a) - scannedAt(b),
  readdDays: (a, b) => a.readdDays - b.readdDays,
};

/** `asc` and `desc` say what comes first in that direction; `initial` applies when the key is chosen. */
export const BROKER_SORTS: Record<BrokerSortKey, { label: string; initial: SortDirection } & Record<SortDirection, string>> = {
  status: { label: 'Status', initial: 'desc', asc: 'Least urgent first', desc: 'Most urgent first' },
  name: { label: 'Name', initial: 'asc', asc: 'A to Z', desc: 'Z to A' },
  priority: { label: 'Priority', initial: 'desc', asc: 'Standard first', desc: 'Crucial first' },
  risk: { label: 'Risk', initial: 'desc', asc: 'Lowest first', desc: 'Highest first' },
  tier: { label: 'Data Sharing', initial: 'asc', asc: 'Basic info first', desc: 'Private info first' },
  category: { label: 'Category', initial: 'asc', asc: 'A to Z', desc: 'Z to A' },
  lastScanned: { label: 'Last Scanned', initial: 'desc', asc: 'Never scanned and oldest first', desc: 'Newest first' },
  readdDays: { label: 'Re-list Cycle', initial: 'asc', asc: 'Shortest first', desc: 'Longest first' },
};

export const startSort = (key: BrokerSortKey): BrokerSort => ({ key, direction: BROKER_SORTS[key].initial });
export const reverseSort = ({ key, direction }: BrokerSort): BrokerSort => ({
  key,
  direction: direction === 'asc' ? 'desc' : 'asc',
});

/** The statuses a user can act on in the opt-out queue. A lower number comes first. */
const QUEUE_RANK: Partial<Record<BrokerStatus, number>> = {
  exposed: 0,
  relisted: 0,
  action_required: 1,
  manual_check: 2,
  unscanned: 3,
};

/** The brokers to step through in the guided browser: those that need basic info only and are still open, most urgent first. */
export function buildBasicOptOutQueue(brokers: DataBroker[]): DataBroker[] {
  return brokers
    .filter(({ removalTier, status }) => removalTier === 'basic' && QUEUE_RANK[status] !== undefined)
    .sort(
      (a, b) =>
        QUEUE_RANK[a.status]! - QUEUE_RANK[b.status]! ||
        BROKER_PRIORITIES.indexOf(a.priority) - BROKER_PRIORITIES.indexOf(b.priority) ||
        byName(a, b),
    );
}

/** A sorted copy. Brokers that are equal in the chosen key are always listed from A to Z, whatever the direction. */
export function sortBrokers(brokers: readonly DataBroker[], { key, direction }: BrokerSort): DataBroker[] {
  const compare = COMPARE[key];
  const sign = direction === 'asc' ? 1 : -1;
  return [...brokers].sort((a, b) => sign * compare(a, b) || byName(a, b));
}
