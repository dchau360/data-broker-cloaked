import type { DatabaseSync } from 'node:sqlite';
import type {
  BrokerEvent,
  BrokerStatus,
  CallGuardSettings,
  CloakedAlias,
  DataBroker,
  MonitoringSettings,
  NumberRule,
  ProtectedProfile,
} from '../shared/types';
import { SEED_BREACHES, breachFromTemplate } from './breaches';
import { BROKER_CATALOG, type CatalogBroker } from './catalog';
import { generatePassword } from './credentials';
import { transaction, upsert } from './db';
import { editorialDefaults } from './editorial';
import { asksMoreThanExposed, exposedFieldsFor, previewExposure } from './exposure';
import {
  SINGLETON_ID,
  aliasToRow,
  breachToRow,
  brokerEventToRow,
  brokerToRow,
  callGuardSettingsToRow,
  monitoringToRow,
  numberRuleToRow,
  profileToRow,
  spamEventToRow,
} from './rows';
import { RISK_SCORES, SPAM_TEMPLATES, evaluateContact } from './spam';
import { addDays, newId, slugify } from './util';

const DEMO_PROFILE: Omit<ProtectedProfile, 'updatedAt'> = {
  id: SINGLETON_ID,
  isConfigured: true,
  isDemo: true,
  fullName: 'Alex Mercer',
  formerNames: ['Alexander Mercer'],
  dob: '1991-06-14',
  addresses: ['1482 Alder Street, Oakland, CA 94607', '305 Birchwood Lane Apt 4B, Portland, OR 97209'],
  phones: ['+1 (415) 555-0137', '+1 (503) 555-0174'],
  emails: ['alex.mercer@example.com', 'amercer91@example.net'],
  relatives: ['Dana Mercer (sister)', 'Robert Mercer (father)', 'Elaine Mercer (mother)'],
  employers: ['Alder & Finch Studio'],
};

/** Status of each broker in the demo data; the others are clear. */
const DEMO_STATUSES: Partial<Record<BrokerStatus, string[]>> = {
  action_required: ['Whitepages', 'Radaris', 'MyLife', 'LexisNexis', 'ZoomInfo'],
  relisted: ['TruePeopleSearch', 'Advanced Background Checks', 'Rehold'],
  exposed: [
    'Nuwber', 'CocoFinder', 'PeopleWhiz', 'IDCrawl', 'Instant Checkmate', 'CyberBackgroundChecks', 'Data Axle',
    'Claritas', 'Alesco Data', 'Equifax Marketing', 'PublicDataUSA', 'PropertyShark', 'BlockShopper',
    'OfficialUSA', 'RocketReach', 'Seamless.AI',
  ],
  in_progress: [
    'PeopleFinder', 'SearchPeopleFree', 'ZabaSearch', 'Pipl', 'TruthFinder', 'PeopleLooker', 'US Search',
    'Epsilon', 'LiveRamp', 'CoreLogic', 'Experian Data Solutions', 'Ownerly', 'Lusha', 'ContactOut',
  ],
  removed: [
    'Spokeo', 'FastPeopleSearch', 'USPhoneBook', 'PeekYou', "That'sThem", 'FamilyTreeNow', 'BeenVerified',
    'Intelius', 'CheckPeople', 'SmartBackgroundChecks', 'Acxiom', 'Lotame', 'TransUnion TrueAudience',
    'ClustrMaps', 'VoterRecords', 'NeighborWho', 'Homemetry', 'Apollo.io',
  ],
};
const demoStatus = (name: string): BrokerStatus =>
  (Object.keys(DEMO_STATUSES) as BrokerStatus[]).find((status) => DEMO_STATUSES[status]!.includes(name)) ?? 'clear';

const ACTIONS: Record<string, { reason: string; steps: string[] }> = {
  Whitepages: {
    reason: 'Whitepages confirms opt-outs with an automated phone call and a 4-digit code.',
    steps: [
      'Open the Whitepages suppression request page and paste the URL of your listing',
      'Choose “I just want to keep my information private” as the reason',
      'Enter a phone number you can answer now',
      'Answer the automated call and type the 4-digit code shown on the page',
      'Return here and mark the verification as complete',
    ],
  },
  Radaris: {
    reason: 'Radaris only removes a profile after you claim it with a code sent by text message.',
    steps: [
      'Open your Radaris profile and select “Control Information”',
      'Sign in with a cloaked alias instead of your personal email',
      'Enter the code sent by text message to claim the profile',
      'Select “Remove Information”, then “Delete all records”',
      'Return here and mark the verification as complete',
    ],
  },
  MyLife: {
    reason: 'MyLife asks for a direct request from the person listed before it deletes a profile.',
    steps: [
      'Copy the opt-out letter generated for MyLife',
      'Send it through the privacy request form on the MyLife website',
      'Reply to the identity confirmation email within 7 days',
      'Save the reference number from the confirmation as the code below',
    ],
  },
  LexisNexis: {
    reason: 'LexisNexis requires proof of identity and address before it suppresses a record.',
    steps: [
      'Open the LexisNexis information suppression request form',
      'Prepare a government ID and a utility bill that shows your current address',
      'Cover the ID number and photo, leaving only your name, address and date of birth visible',
      'Upload both documents and submit the form',
      'Return here with the request number from the confirmation page',
    ],
  },
  ZoomInfo: {
    reason: 'ZoomInfo emailed a verification code to the business address on your profile.',
    steps: [
      'Open the ZoomInfo privacy center and select “Remove my profile”',
      'Enter the business email shown on your listing',
      'Copy the code from the email, which expires after 24 hours',
      'Submit the code and confirm the removal',
      'Return here and mark the verification as complete',
    ],
  },
};

type EventSeed = Omit<BrokerEvent, 'id' | 'brokerName' | 'createdAt'> & { daysAgo: number };

/** Builds the broker and its history; `n` is its position among brokers with the same status. */
function buildBroker(
  entry: CatalogBroker,
  status: BrokerStatus,
  n: number,
  profile: ProtectedProfile,
  at: (daysAgo: number) => string,
): { broker: DataBroker; events: EventSeed[] } {
  const { id, name, domain, avgRemovalDays } = entry;
  const exposedFields = status === 'clear' ? [] : exposedFieldsFor(entry, profile);

  const broker: DataBroker = {
    ...entry,
    status,
    asksMoreThanExposed: asksMoreThanExposed(entry.requiredInfoToRemove, exposedFields),
    submittedEmails: [],
    exposedFields,
    exposedDataPreview: previewExposure(exposedFields, profile),
    lastScannedAt: at(3),
    reappearanceCount: 0,
    isCustom: false,
    ...editorialDefaults(entry),
    linkStatus: 'unknown',
  };
  const events: EventSeed[] = [];
  const log = (daysAgo: number, eventType: BrokerEvent['eventType'], title: string, description: string) =>
    events.push({ brokerId: id, eventType, title, description, daysAgo });

  const found = (daysAgo: number) =>
    log(daysAgo, 'exposure_detected', 'Exposure found', `${name} lists ${exposedFields.length} types of your data`);
  const requested = (daysAgo: number) =>
    log(daysAgo, 'removal_requested', 'Removal requested', `Opt-out request queued for ${domain}`);
  const acknowledged = (daysAgo: number) =>
    log(daysAgo, 'broker_acknowledged', 'Request acknowledged', `${name} is processing the request`);
  const removed = (daysAgo: number) =>
    log(daysAgo, 'removal_confirmed', 'Removal confirmed', `Your listing on ${domain} is gone`);

  switch (status) {
    case 'removed': {
      // Spread over the last eight weeks, with more removals in recent weeks.
      const removedDaysAgo = 1.5 + 52 * (n / 17) ** 1.4;
      const requestedDaysAgo = removedDaysAgo + avgRemovalDays * 0.8;
      broker.requestSentAt = at(requestedDaysAgo);
      broker.removedAt = at(removedDaysAgo);
      found(requestedDaysAgo + 1);
      requested(requestedDaysAgo);
      acknowledged(requestedDaysAgo - avgRemovalDays * 0.3);
      removed(removedDaysAgo);
      break;
    }
    case 'in_progress': {
      const requestedDaysAgo = avgRemovalDays * (0.2 + 0.05 * n);
      broker.requestSentAt = at(requestedDaysAgo);
      broker.estimatedCompletionAt = at(requestedDaysAgo - avgRemovalDays);
      found(requestedDaysAgo + 1.5);
      requested(requestedDaysAgo);
      acknowledged(requestedDaysAgo * 0.6);
      break;
    }
    case 'action_required': {
      const action = ACTIONS[name]!;
      const raisedDaysAgo = 0.8 + n * 1.3;
      broker.actionRequiredReason = action.reason;
      broker.actionRequiredSteps = action.steps;
      broker.requestSentAt = at(raisedDaysAgo + 4);
      found(raisedDaysAgo + 5);
      requested(raisedDaysAgo + 4);
      log(raisedDaysAgo, 'action_required', 'Your action is needed', action.reason);
      break;
    }
    case 'relisted': {
      const relistedDaysAgo = 2 + n * 4;
      broker.reappearanceCount = n + 1;
      found(relistedDaysAgo + 42);
      requested(relistedDaysAgo + 41);
      removed(relistedDaysAgo + 41 - avgRemovalDays);
      log(relistedDaysAgo, 'relisted', 'Listing reappeared', `${name} published your data again after removing it`);
      break;
    }
    case 'exposed':
      found(3 + n * 1.7);
      break;
    default:
      log(3, 'rescan_completed', 'No listing found', `No match for your profile on ${domain}`);
  }
  return { broker, events };
}

type AliasSeed = Omit<CloakedAlias, 'id' | 'password' | 'createdAt' | 'lastUsedAt'> & {
  createdDaysAgo: number;
  usedDaysAgo: number;
};

const on = { forwardEmail: true, forwardSms: true };
const off = { forwardEmail: false, forwardSms: false };
const ALIASES: AliasSeed[] = [
  { label: 'Amazon', category: 'shopping', website: 'amazon.com', email: 'amazon.k7x2p@cloaked.id', phone: '+1 (415) 555-0112', username: 'cedar_falcon_4821', status: 'active', ...on, forwardedCount: 142, blockedCount: 6, createdDaysAgo: 210, usedDaysAgo: 0.4 },
  { label: 'Chase Bank', category: 'finance', website: 'chase.com', email: 'chase.m3q9t@cloaked.id', phone: '+1 (212) 555-0186', username: 'silver_summit_7730', status: 'active', ...on, forwardedCount: 58, blockedCount: 0, notes: 'Statements and fraud alerts only.', createdDaysAgo: 195, usedDaysAgo: 1.2 },
  { label: 'Instagram', category: 'social', website: 'instagram.com', email: 'instagram.v8d4n@cloaked.id', phone: '+1 (512) 555-0129', username: 'lunar_heron_2096', status: 'active', forwardEmail: true, forwardSms: false, forwardedCount: 37, blockedCount: 12, createdDaysAgo: 160, usedDaysAgo: 2.1 },
  { label: 'Airbnb', category: 'travel', website: 'airbnb.com', email: 'airbnb.r2w6h@cloaked.id', phone: '+1 (303) 555-0155', username: 'amber_canyon_5514', status: 'active', ...on, forwardedCount: 24, blockedCount: 1, createdDaysAgo: 120, usedDaysAgo: 9 },
  { label: 'CVS Pharmacy', category: 'health', website: 'cvs.com', email: 'cvs.p5j8b@cloaked.id', phone: '+1 (617) 555-0143', username: 'gentle_willow_3378', status: 'active', ...on, forwardedCount: 41, blockedCount: 27, notes: 'Marketing volume jumped recently. Consider rotating this alias.', createdDaysAgo: 98, usedDaysAgo: 3.6 },
  { label: 'PG&E', category: 'utilities', website: 'pge.com', email: 'pge.t9c3z@cloaked.id', phone: '+1 (415) 555-0191', username: 'copper_ember_6642', status: 'active', ...on, forwardedCount: 19, blockedCount: 0, createdDaysAgo: 85, usedDaysAgo: 12 },
  { label: 'Fashion Newsletter', category: 'shopping', email: 'fashion-newsletter.h4y7s@cloaked.id', phone: '+1 (720) 555-0108', username: 'velvet_comet_1187', status: 'muted', ...off, forwardedCount: 63, blockedCount: 88, createdDaysAgo: 140, usedDaysAgo: 21 },
  { label: 'Marketplace Listing', category: 'other', website: 'craigslist.org', email: 'marketplace-listing.w6f2k@cloaked.id', phone: '+1 (971) 555-0167', username: 'rapid_otter_9043', status: 'burned', ...off, forwardedCount: 11, blockedCount: 134, notes: 'Burned after the listing attracted scam texts.', createdDaysAgo: 75, usedDaysAgo: 34 },
];

const NUMBER_RULES: (Omit<NumberRule, 'id' | 'createdAt'> & { daysAgo: number })[] = [
  { pattern: '+1 (888) 555-*', type: 'block', label: 'Toll-free robocallers', hitCount: 23, daysAgo: 60 },
  { pattern: '+1 (929) 555-0131', type: 'block', label: 'Fake parcel texts', hitCount: 4, daysAgo: 18 },
  { pattern: '+1 (510) 555-0126', type: 'allow', label: 'Oakland Family Dental', hitCount: 6, daysAgo: 90 },
  { pattern: '+1 (503) 555-0119', type: 'allow', label: 'Robert Mercer', hitCount: 15, daysAgo: 90 },
];

const CALL_GUARD: CallGuardSettings = {
  callScreeningEnabled: true,
  textFilterEnabled: true,
  blockNeighborSpoofing: false,
  screenUnknownCallers: true,
  blockPhishingLinks: true,
  sensitivity: 'balanced',
  screeningGreeting: 'Hi, this number is protected by Cloaked. Please say your name and why you are calling.',
};

const MONITORING: Omit<MonitoringSettings, 'lastFullScanAt' | 'nextScheduledScanAt'> = {
  autoRescanEnabled: true,
  frequency: 'weekly',
  autoSubmitRemovals: false,
  desktopNotifications: true,
  relistAlerts: true,
};

export type SeedMode = 'fresh' | 'demo';

/** Fills an empty database. Safe to call from two processes at once. */
export function seedIfEmpty(db: DatabaseSync, now: Date, mode: SeedMode): void {
  const isSeeded = () => db.prepare('SELECT 1 FROM profile LIMIT 1').get() !== undefined;
  if (isSeeded()) return;
  transaction(db, () => {
    // Another process may have seeded while this one waited for the write lock.
    if (isSeeded()) return;
    if (mode === 'demo') seedDemo(db, now);
    else seedFresh(db, now);
  });
}

/** Writes an empty profile, unscanned brokers and default settings. Expects empty tables. */
export function seedFresh(db: DatabaseSync, now: Date): void {
  const profile: ProtectedProfile = {
    id: SINGLETON_ID,
    isConfigured: false,
    isDemo: false,
    fullName: '',
    formerNames: [],
    dob: '',
    addresses: [],
    phones: [],
    emails: [],
    relatives: [],
    employers: [],
    updatedAt: now.toISOString(),
  };
  upsert(db, 'profile', profileToRow(profile));

  for (const entry of BROKER_CATALOG) {
    const broker: DataBroker = {
      ...entry,
      status: 'unscanned',
      asksMoreThanExposed: asksMoreThanExposed(entry.requiredInfoToRemove, []),
      submittedEmails: [],
      exposedFields: [],
      exposedDataPreview: {},
      lastScannedAt: '',
      reappearanceCount: 0,
      isCustom: false,
      ...editorialDefaults(entry),
      linkStatus: 'unknown',
    };
    upsert(db, 'brokers', brokerToRow(broker));
  }

  upsert(db, 'call_guard_settings', callGuardSettingsToRow(CALL_GUARD));
  upsert(
    db,
    'monitoring_settings',
    monitoringToRow({ ...MONITORING, lastFullScanAt: null, nextScheduledScanAt: null }),
  );
}

/** Writes the fictional sample profile with a history of removals, aliases, breaches and spam. Expects empty tables. */
export function seedDemo(db: DatabaseSync, now: Date): void {
  const at = (daysAgo: number) => addDays(now, -daysAgo).toISOString();

  const profile: ProtectedProfile = { ...DEMO_PROFILE, updatedAt: at(12) };
  upsert(db, 'profile', profileToRow(profile));

  const seenPerStatus = new Map<BrokerStatus, number>();
  const events: EventSeed[] = [];
  for (const entry of BROKER_CATALOG) {
    const status = demoStatus(entry.name);
    const n = seenPerStatus.get(status) ?? 0;
    seenPerStatus.set(status, n + 1);
    const built = buildBroker(entry, status, n, profile, at);
    upsert(db, 'brokers', brokerToRow(built.broker));
    events.push(...built.events);
  }
  // Oldest first, so that insertion order matches time order.
  events.sort((a, b) => b.daysAgo - a.daysAgo);
  for (const { daysAgo, ...event } of events) {
    upsert(db, 'broker_events', brokerEventToRow({ ...event, id: newId('evt'), createdAt: at(daysAgo) }));
  }

  for (const { createdDaysAgo, usedDaysAgo, ...alias } of ALIASES) {
    upsert(
      db,
      'aliases',
      aliasToRow({
        ...alias,
        id: `als_${slugify(alias.label)}`,
        password: generatePassword(),
        createdAt: at(createdDaysAgo),
        lastUsedAt: at(usedDaysAgo),
      }),
    );
  }

  const completedSteps = [1, 0, 2, 3, 3, 0];
  SEED_BREACHES.forEach((template, i) => {
    const identifier = i === 0 ? `${profile.fullName} (name and SSN)` : profile.emails[i % 2]!;
    upsert(db, 'breaches', breachToRow(breachFromTemplate(template, identifier, at(6 + i * 11), completedSteps[i])));
  });

  upsert(db, 'call_guard_settings', callGuardSettingsToRow(CALL_GUARD));

  const rules = NUMBER_RULES.map(({ daysAgo, ...rule }) => ({
    ...rule,
    id: `rul_${slugify(rule.label)}`,
    createdAt: at(daysAgo),
  }));
  for (const rule of rules) upsert(db, 'number_rules', numberRuleToRow(rule));

  [...SPAM_TEMPLATES].reverse().forEach((template, i, all) => {
    const riskScore = RISK_SCORES[template.category];
    const { action, reason } = evaluateContact({ ...template, riskScore }, CALL_GUARD, rules);
    const createdAt = at(0.3 + (all.length - 1 - i) * 1.1);
    upsert(db, 'spam_events', spamEventToRow({ ...template, id: newId('spm'), riskScore, action, reason, createdAt }));
  });

  upsert(db, 'monitoring_settings', monitoringToRow({ ...MONITORING, lastFullScanAt: at(3), nextScheduledScanAt: at(-4) }));
}
