import { describe, expect, it } from 'vitest';
import { BROKER_CATALOG } from '../core/catalog';
import { editorialDefaults } from '../core/editorial';
import { BROKER_SORT_KEYS, BROKER_SORTS, type BrokerSortKey, type SortDirection, buildBasicOptOutQueue, reverseSort, sortBrokers, startSort } from '../src/lib/broker-sort';
import { BROKER_CATEGORIES, BROKER_STATUSES, type DataBroker } from '../shared/types';

const BASE: DataBroker = {
  ...BROKER_CATALOG[0]!,
  status: 'unscanned',
  asksMoreThanExposed: false,
  exposedFields: [],
  exposedDataPreview: {},
  lastScannedAt: '',
  reappearanceCount: 0,
  isCustom: false,
  ...editorialDefaults({ category: 'people_search', riskLevel: 'high', optOutMethod: 'automated_form' }),
  linkStatus: 'unknown',
  submittedEmails: [],
};
const broker = (name: string, fields: Partial<DataBroker> = {}): DataBroker => ({ ...BASE, id: name, name, ...fields });
const names = (brokers: DataBroker[], key: BrokerSortKey, direction: SortDirection) =>
  sortBrokers(brokers, { key, direction }).map((b) => b.name);

/** Checks both directions of an order without ties, starting from two different input orders. */
function expectOrder(key: BrokerSortKey, ascending: DataBroker[]) {
  const expected = ascending.map((b) => b.name);
  for (const input of [ascending, ascending.toReversed()]) {
    expect(names(input, key, 'asc')).toEqual(expected);
    expect(names(input, key, 'desc')).toEqual(expected.toReversed());
  }
}

describe('sortBrokers', () => {
  it('sorts names without regard to case, and numbers in them by value', () => {
    expectOrder('name', [broker('411'), broker('1000 People'), broker('acxiom'), broker('BeenVerified'), broker('Spokeo')]);
  });

  it('sorts by priority, then by risk', () => {
    expectOrder('priority', [
      broker('F', { priority: 'standard', riskLevel: 'low' }),
      broker('A', { priority: 'standard', riskLevel: 'high' }),
      broker('E', { priority: 'high', riskLevel: 'medium' }),
      broker('B', { priority: 'crucial', riskLevel: 'low' }),
      broker('D', { priority: 'crucial', riskLevel: 'high' }),
    ]);
  });

  it('sorts by risk', () => {
    expectOrder('risk', [broker('B', { riskLevel: 'low' }), broker('C', { riskLevel: 'medium' }), broker('A', { riskLevel: 'high' })]);
  });

  it('sorts by tier, then by whether a broker asks for more than it exposes', () => {
    expectOrder('tier', [
      broker('D', { removalTier: 'basic' }),
      broker('C', { removalTier: 'basic', asksMoreThanExposed: true }),
      broker('B', { removalTier: 'sensitive' }),
      broker('A', { removalTier: 'sensitive', asksMoreThanExposed: true }),
    ]);
  });

  it('puts the statuses that need attention first when descending', () => {
    const order = [
      'exposed', 'relisted', 'action_required', 'manual_check', 'in_progress', 'queued', 'unscanned', 'skipped', 'removed', 'clear',
      'defunct',
    ] as const;
    expect([...order].sort()).toEqual([...BROKER_STATUSES].sort());
    expectOrder('status', order.map((status) => broker(status, { status })).reverse());
  });

  it('sorts categories by the label on screen, not by their id', () => {
    const labels = ['b2b_leadgen', 'background_check', 'financial_credit', 'marketing_adtech', 'people_search', 'public_records'] as const;
    expect([...labels].sort()).toEqual([...BROKER_CATEGORIES].sort());
    expectOrder('category', labels.map((category) => broker(category, { category })));
  });

  it('sorts by last scan, with never scanned brokers first ascending and last descending', () => {
    expectOrder('lastScanned', [
      broker('Never'),
      broker('Old', { lastScannedAt: '2025-12-31T23:59:59.000Z' }),
      broker('New', { lastScannedAt: '2026-03-10T12:00:00.000Z' }),
    ]);
  });

  it('sorts by re-list cycle as a number', () => {
    expectOrder('readdDays', [broker('C', { readdDays: 30 }), broker('A', { readdDays: 90 }), broker('B', { readdDays: 120 })]);
  });

  it.each(BROKER_SORT_KEYS.filter((key) => key !== 'name'))('lists equal brokers from A to Z in both directions of %s', (key) => {
    const equal = [broker('Charlie'), broker('alpha'), broker('Bravo')];
    expect(names(equal, key, 'asc')).toEqual(['alpha', 'Bravo', 'Charlie']);
    expect(names(equal, key, 'desc')).toEqual(['alpha', 'Bravo', 'Charlie']);
  });

  it('does not depend on the input order for brokers of the same name, and leaves its input alone', () => {
    const input = [broker('Same', { id: '2' }), broker('Same', { id: '1' })];
    const ids = (list: DataBroker[]) => sortBrokers(list, startSort('risk')).map((b) => b.id);
    expect(ids(input)).toEqual(['1', '2']);
    expect(ids(input.toReversed())).toEqual(['1', '2']);
    expect(input.map((b) => b.id)).toEqual(['2', '1']);
  });
});

describe('buildBasicOptOutQueue', () => {
  const ids = (brokers: DataBroker[]) => buildBasicOptOutQueue(brokers).map((b) => b.id);
  const basic = (name: string, fields: Partial<DataBroker> = {}) => broker(name, { removalTier: 'basic', ...fields });

  it('keeps only the statuses that the user can act on', () => {
    const queue = buildBasicOptOutQueue(BROKER_STATUSES.map((status) => basic(status, { status })));
    expect(queue.map((b) => b.status).sort()).toEqual(['action_required', 'exposed', 'manual_check', 'relisted', 'unscanned']);
  });

  it('never includes a broker that requires private info, whatever its status', () => {
    expect(ids(BROKER_STATUSES.map((status) => broker(status, { status, removalTier: 'sensitive', priority: 'crucial' })))).toEqual([]);
  });

  it('sorts by urgency, then by priority, then by name', () => {
    const expected = [
      basic('Z', { status: 'exposed', priority: 'crucial' }),
      basic('B', { status: 'exposed', priority: 'high' }),
      // Exposed and re-listed brokers are equally urgent.
      basic('C', { status: 'relisted', priority: 'high' }),
      basic('A', { status: 'exposed', priority: 'standard' }),
      basic('D', { status: 'action_required', priority: 'standard' }),
      basic('E', { status: 'manual_check', priority: 'crucial' }),
      basic('F', { status: 'unscanned', priority: 'crucial' }),
      basic('G', { status: 'unscanned', priority: 'standard' }),
      basic('h', { status: 'unscanned', priority: 'standard' }),
    ];
    const names = expected.map((b) => b.id);
    expect(ids(expected)).toEqual(names);
    expect(ids(expected.toReversed())).toEqual(names);
  });

  it('leaves its input alone', () => {
    const input = [basic('B'), basic('A')];
    expect(ids(input)).toEqual(['A', 'B']);
    expect(input.map((b) => b.id)).toEqual(['B', 'A']);
  });
});

describe('sort direction', () => {
  it('starts each key in its most useful direction, and reverses it', () => {
    expect(Object.fromEntries(BROKER_SORT_KEYS.map((key) => [key, BROKER_SORTS[key].initial]))).toEqual({
      name: 'asc',
      category: 'asc',
      tier: 'asc',
      readdDays: 'asc',
      status: 'desc',
      priority: 'desc',
      risk: 'desc',
      lastScanned: 'desc',
    });
    expect(startSort('name')).toEqual({ key: 'name', direction: 'asc' });
    expect(reverseSort(startSort('name'))).toEqual({ key: 'name', direction: 'desc' });
    expect(reverseSort(reverseSort(startSort('risk')))).toEqual(startSort('risk'));
  });
});
