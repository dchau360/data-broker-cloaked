import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import { normalizeEmail } from '../shared/email-submissions';
import type { ServiceContract } from '../shared/ipc';
import {
  BROKER_CATEGORIES,
  BROKER_PRIORITIES,
  BROKER_STATUSES,
  type ActivityItem,
  type AliasCredentials,
  type AliasFilter,
  type BreachFilter,
  type BreachUpdate,
  type BrokerDetailResponse,
  type BrokerEvent,
  type BrokerEventType,
  type BrokerFilter,
  type BrokerLinks,
  type BrokerRescanResult,
  type BrokerStatus,
  type BrokerUpdate,
  type BulkRemovalInput,
  type BulkRemovalResult,
  type CallGuardOverview,
  type CallGuardSettings,
  type CallGuardSettingsUpdate,
  type CloakedAlias,
  type CreateAliasInput,
  type CustomBrokerInput,
  type DarkWebBreach,
  type DarkWebScanResult,
  type DashboardOverview,
  type DataBroker,
  type EmailDraftInput,
  type EmailOptOutMethod,
  type EmailSubmission,
  type EmailSubmissionInput,
  type EmailSubmissionMethod,
  type EmailOptOutPayload,
  type EmailSendInput,
  type LinkCheckBatchResult,
  type LookupKind,
  type ManualCheckInput,
  type ManualCheckVerdict,
  type MonitoringSettings,
  type MonitoringSettingsUpdate,
  type NumberRule,
  type NumberRuleInput,
  type OptOutCheckInput,
  type OptOutContact,
  type OptOutSnapshot,
  type PageMonitorBatchResult,
  type PageMonitorResult,
  type PrivacyReport,
  type ProfileUpdate,
  type ProtectedProfile,
  type QuickLookupInput,
  type QuickLookupResult,
  type RecheckScheduleResponse,
  type RegistryCrossDomainFlag,
  type RegistryPreviewInput,
  type RegistrySource,
  type RegistrySyncInput,
  type RegistrySyncPreview,
  type RegistrySyncResult,
  type RegistrySyncStatus,
  type ReportExport,
  type ReportFormat,
  type RequestRemovalInput,
  type RescanResult,
  type SafetySettings,
  type SafetySettingsUpdate,
  type ScanFrequency,
  type ScanProgressEvent,
  type ScanResult,
  type SimulateResponsesInput,
  type SimulateResponsesResult,
  type SimulateSpamInput,
  type SkipBrokerInput,
  type SmtpSettings,
  type SmtpSettingsUpdate,
  type SpamCategory,
  type SpamEvent,
  type TrendPoint,
  type UpdateAliasInput,
  type VerificationInput,
} from '../shared/types';
import { DISCOVERABLE_BREACHES, breachFromTemplate, checklistStatus } from './breaches';
import { CUSTOM_REQUIRED_INFO, CUSTOM_SHARING_NOTE, type LookupQuery, getBrokerLinks, getKnownOptOutUrl } from './catalog';
import { generateCredentials, generatePassword } from './credentials';
import { type Row, type RowInput, type TableName, clearAllTables, openDatabase, transaction, upsert } from './db';
import { checkDomainTrust } from './domain-trust';
import { editorialDefaults, nextRecheckDueAt } from './editorial';
import { buildEmailOptOutPayload } from './email';
import {
  asksForSensitiveInfo,
  asksMoreThanExposed,
  exposedFieldsFor,
  indexesIdentifier,
  previewExposure,
  primaryIdentifier,
  refreshListing,
} from './exposure';
import { buildOptOutLetter, emailsInLetter } from './letter';
import { checkOptOutLinkBatch } from './link-checker';
import { type LiveCheckResult, checkBrokerLive, runLiveScanBatch } from './live-scanner';
import { captureOptOutPageBatch, compareSnapshots, isComparable } from './page-monitor';
import { resolveDbPath } from './paths';
import { redactProfile } from './redact';
import {
  type LoadedRegistry,
  REGISTRY_BUNDLED_URL,
  REGISTRY_LICENSE,
  REGISTRY_RAW_URL,
  REGISTRY_REPO,
  type RegistryBroker,
  RegistryIntegrityError,
  fetchGitHubRegistry,
  loadBundledRegistry,
  registryFingerprint,
} from './registry-sync';
import { REPORT_DISCLOSURE, renderReportHtml } from './report';
import {
  SINGLETON_ID,
  aliasFromRow,
  aliasToRow,
  breachFromRow,
  breachToRow,
  brokerEventFromRow,
  brokerEventToRow,
  brokerFromRow,
  brokerToRow,
  callGuardSettingsFromRow,
  callGuardSettingsToRow,
  emailSubmissionFromRow,
  monitoringFromRow,
  monitoringToRow,
  numberRuleFromRow,
  numberRuleToRow,
  profileFromRow,
  profileToRow,
  safetySettingsFromRow,
  safetySettingsToRow,
  smtpSettingsFromRow,
  smtpSettingsToRow,
  snapshotFromRow,
  snapshotToRow,
  spamEventFromRow,
  spamEventToRow,
} from './rows';
import {
  ValidationError,
  aliasFilterSchema,
  breachFilterSchema,
  breachUpdateSchema,
  brokerFilterSchema,
  brokerUpdateSchema,
  bulkRemovalSchema,
  callGuardUpdateSchema,
  createAliasSchema,
  customBrokerSchema,
  emailDraftSchema,
  emailOptOutSentSchema,
  emailSendSchema,
  emailSubmissionSchema,
  idSchema,
  manualCheckSchema,
  monitoringUpdateSchema,
  numberRuleSchema,
  optOutCheckSchema,
  parse,
  profileUpdateSchema,
  quickLookupSchema,
  registryPreviewSchema,
  registrySyncSchema,
  reportFormatSchema,
  requestRemovalSchema,
  safetyUpdateSchema,
  simulateResponsesSchema,
  simulateSpamSchema,
  skipBrokerSchema,
  smtpSettingsSchema,
  submittedEmailSchema,
  updateAliasSchema,
  verificationSchema,
} from './schemas';
import { computePrivacyScore } from './score';
import { type SeedMode, seedDemo, seedFresh, seedIfEmpty } from './seed';
import { RISK_SCORES, SPAM_TEMPLATES, evaluateContact, normalizeNumber } from './spam';
import { DAY_MS, addDays, newId, plural } from './util';

export class NotFoundError extends Error {
  override name = 'NotFoundError';
}

/** The operation is valid but not in the record's current state. */
export class ConflictError extends Error {
  override name = 'ConflictError';
}

export interface CloakedServiceOptions {
  /** Defaults to the database shared by the app and the MCP server. Use `:memory:` in tests. */
  dbPath?: string;
  /** What to fill a new database with (default `fresh`). Has no effect on an existing one. */
  seedMode?: SeedMode;
  now?: () => Date;
  /** Drives the simulated broker responses, breaches and spam; returns a value in [0, 1). */
  random?: () => number;
  /** Makes the requests of live checks and registry syncs. Pass a fake in tests, so that they never reach a real site. */
  fetchImpl?: typeof fetch;
}

/** Position in the event tables, used to find alerts recorded by any process since then. */
export interface AlertCursor {
  brokerEvents: number;
  spamEvents: number;
}

export interface Alerts {
  exposures: BrokerEvent[];
  relistings: BrokerEvent[];
  blockedSpam: SpamEvent[];
  cursor: AlertCursor;
}

/** For brokers whose usual pace is not known. */
const DEFAULT_REMOVAL_DAYS = 30;

const FREQUENCY_DAYS: Record<ScanFrequency, number> = { weekly: 7, biweekly: 14, monthly: 30 };

/** Order of broker lists: what needs the user first. */
const STATUS_ORDER: BrokerStatus[] = [
  'action_required',
  'relisted',
  'exposed',
  'manual_check',
  'queued',
  'in_progress',
  'skipped',
  'unscanned',
  'removed',
  'clear',
  'defunct',
];

const isResolved = (b: DataBroker) => b.status === 'removed' || b.status === 'clear';
const NOT_OPEN: BrokerStatus[] = ['removed', 'clear', 'skipped', 'defunct', 'unscanned', 'manual_check'];
/** Listings the user still wants gone: neither resolved, skipped, defunct nor unknown. */
const isOpen = (b: DataBroker) => !NOT_OPEN.includes(b.status);
const isRemovable = (b: DataBroker) => b.status === 'exposed' || b.status === 'relisted';

const NOT_REMOVABLE: Record<Exclude<BrokerStatus, 'exposed' | 'relisted'>, string> = {
  unscanned: 'it has not been scanned yet',
  manual_check: 'it needs a manual check first',
  skipped: 'you chose not to share information with it',
  queued: 'a removal is already queued',
  in_progress: 'a removal is already in progress',
  action_required: 'it is waiting for your verification',
  removed: 'the listing is already removed',
  clear: 'no listing was found',
  defunct: 'it is marked defunct',
};

/** Statuses in which nobody has seen a listing of the user, so an opt-out would only hand the broker their details. */
const UNCONFIRMED: BrokerStatus[] = ['unscanned', 'clear', 'manual_check', 'defunct'];

const SKIPPABLE: BrokerStatus[] = ['exposed', 'relisted', 'manual_check', 'action_required', 'queued'];
/** Statuses that an exposure scan checks. The others wait for a request, are defunct, or were settled by the user or a rescan. */
const SCANNABLE: BrokerStatus[] = ['unscanned', 'clear', 'manual_check', 'exposed', 'relisted'];

/** Statuses that a dead domain may turn into defunct. The others hold a listing, a request or a decision of the user. */
const AUTO_DEFUNCT: BrokerStatus[] = ['unscanned', 'manual_check', 'clear'];

/** How each verdict of a manual check is recorded in the timeline. */
const VERDICT_EVENTS: Record<ManualCheckVerdict, { type: BrokerEventType; title: string; description: string }> = {
  exposed: { type: 'exposure_detected', title: 'Listing confirmed by you', description: 'You saw your data on the site.' },
  clear: { type: 'rescan_completed', title: 'No listing found by you', description: 'You searched the site and found no listing.' },
  in_progress: { type: 'removal_requested', title: 'Opt-out submitted by you', description: 'You submitted an opt-out on the site.' },
  removed: { type: 'removal_confirmed', title: 'Removal confirmed by you', description: 'You checked that your listing is gone.' },
  skipped: { type: 'skipped_sharing', title: 'Skipped by you', description: 'You decided to leave this broker for now.' },
  defunct: { type: 'status_changed', title: 'Marked defunct / parked', description: 'The site is gone, parked or for sale.' },
};

/**
 * The only columns that a registry sync changes on a broker that is already tracked. Everything else is the user's:
 * their status, notes, exposure and removal history.
 */
const REGISTRY_COLUMNS = [
  'privacy_email',
  'removal_tier',
  'required_info_to_remove',
  'sharing_risk_note',
  'has_public_search',
  'opt_out_url',
  'instructions_md',
  'requires_captcha',
  'requires_id',
  'requires_phone',
  'charges_fee',
  'last_verified_at',
  'registry_source',
  'priority',
  'automation_tier',
  'readd_days',
  'ca_drop_eligible',
  'link_status',
  'link_http_status',
  'link_final_url',
  'link_checked_at',
  'link_redirect_warning',
] as const;

/** For "Submitted a@example.com …" in the timeline. */
const SUBMISSION_METHOD_WORDS: Record<EmailSubmissionMethod, string> = {
  guided_form: 'via the opt-out form',
  mailto: 'via your mail app',
  smtp: 'via your mail server',
  manual: '(marked by hand)',
};

/** What a check of the opt-out link in this app found. */
const LINK_COLUMNS = ['link_status', 'link_http_status', 'link_final_url', 'link_checked_at', 'link_redirect_warning'] as const;

/** A registry broker as it is first tracked. A domain is unique, and its dots keep the id apart from catalog ids. */
const newRegistryBroker = (entry: RegistryBroker): DataBroker => ({
  ...entry,
  id: `brk_${entry.domain}`,
  status: 'unscanned',
  avgRemovalDays: DEFAULT_REMOVAL_DAYS,
  asksMoreThanExposed: asksMoreThanExposed(entry.requiredInfoToRemove, []),
  exposedFields: [],
  exposedDataPreview: {},
  lastScannedAt: '',
  reappearanceCount: 0,
  isCustom: false,
  registrySource: REGISTRY_REPO,
  submittedEmails: [],
});

/** True when the sync would replace the opt-out page that the app opens, so that what is known about it is outdated. */
const replacesOptOutUrl = ({ domain, opt_out_url }: Row, { optOutUrl }: RegistryBroker): boolean => {
  const known = (url: string | undefined) => getKnownOptOutUrl({ domain: String(domain), optOutUrl: url });
  return known((opt_out_url as string | null) ?? undefined) !== known(optOutUrl);
};

/**
 * What a sync would save in `REGISTRY_COLUMNS` of a broker that is already tracked. An address that is already known
 * is kept when the registry has none. A sensitive broker never becomes basic, and keeps its list of what it asks for:
 * otherwise a gap in the registry would remove the confirmation, or leave it with nothing to show. A link check of
 * our own is more recent than the registry's, and is kept for as long as the link is the same.
 */
function refreshedColumns(current: Row, entry: RegistryBroker): RowInput {
  const next = brokerToRow(newRegistryBroker(entry));
  next.privacy_email ??= current.privacy_email!;
  if (current.removal_tier === 'sensitive' && next.removal_tier === 'basic') {
    for (const column of ['removal_tier', 'required_info_to_remove', 'sharing_risk_note']) next[column] = current[column]!;
  }
  if (current.link_checked_at !== null && !replacesOptOutUrl(current, entry)) {
    for (const column of LINK_COLUMNS) next[column] = current[column]!;
  }
  return Object.fromEntries(REGISTRY_COLUMNS.map((column) => [column, next[column]!]));
}

const SAMPLE_SIZE = 25;

/** Brokers per batch of opt-out checks when none are named: more than the starter list, and done in a minute or two. */
const DEFAULT_CHECK_LIMIT = 100;
const DUE_SOON_DAYS = 14;
const MAX_CHANGE_SUMMARY = 1000;
/** Matches the snapshots for which `isComparable` is true. */
const COMPARABLE_SQL = 'bot_blocked = 0 AND http_status IS NOT NULL AND http_status BETWEEN 200 AND 299';

const NEW_BREACH_CHANCE = 0.4;

const DEFAULT_SAFETY_SETTINGS: SafetySettings = {
  strictDomainMatch: true,
  confirmedListingsOnly: true,
  openHomepageFirst: false,
  useAliasForOptOuts: false,
  optOutAliasId: null,
  previewRegistryDiff: true,
  autoFillOnGuidedLoad: true,
};

const DEFAULT_SMTP_SETTINGS: SmtpSettings = {
  enabled: false,
  host: '',
  port: 587,
  secure: false,
  username: '',
  fromEmail: '',
  hasPassword: false,
};

const byAttention = (a: DataBroker, b: DataBroker) =>
  STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.name.localeCompare(b.name);

const LOOKUP_NOUNS: Record<LookupKind, string> = {
  phone: 'phone numbers',
  email: 'email addresses',
  name: 'names',
  address: 'addresses',
};

/** The saved identifiers of each kind; the first is the one that listings show. */
const identifiersOf = (profile: ProtectedProfile, kind: LookupKind): string[] =>
  ({
    phone: profile.phones,
    email: profile.emails,
    name: [profile.fullName, ...profile.formerNames].filter(Boolean),
    address: profile.addresses,
  })[kind];

/** Ignores formatting, and for phone numbers the US country code. */
const isSameIdentifier = (kind: LookupKind, a: string, b: string): boolean => {
  const key = (value: string) =>
    kind === 'phone'
      ? value.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
      : value.toLowerCase().replace(/[\s,]+/g, ' ').trim();
  return key(a) === key(b);
};

const aliasOf = ({ usingAliasEmail, optOutReplyEmail }: OptOutContact): string | undefined =>
  usingAliasEmail ? optOutReplyEmail : undefined;

const matches = (needle: string | undefined, ...haystack: (string | undefined)[]) =>
  !needle || haystack.some((value) => value?.toLowerCase().includes(needle.toLowerCase()));

/** Drops undefined values, so that spreading an update leaves omitted fields alone. */
const defined = <T extends object>(value: T) =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as {
    [K in keyof T]: Exclude<T[K], undefined>;
  };

/**
 * All domain operations over the shared SQLite database. Nothing is cached, so changes made by
 * another process are visible immediately. Scans and re-checks open the live sites of brokers. Broker
 * responses, breach searches and spam are simulated locally, and a queued removal is only a local record.
 */
export class CloakedService implements ServiceContract {
  readonly dbPath: string;
  private readonly db: DatabaseSync;
  private readonly now: () => Date;
  private readonly random: () => number;
  private readonly fetchImpl: typeof fetch;
  /** Runs in progress, so that asking twice does not search every site twice. */
  private exposureScan: Promise<ScanResult> | undefined;
  private rescanCheck: Promise<RescanResult> | undefined;

  constructor(options: CloakedServiceOptions = {}) {
    this.dbPath = resolveDbPath(options.dbPath);
    this.now = options.now ?? (() => new Date());
    this.random = options.random ?? Math.random;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.db = openDatabase(this.dbPath);
    seedIfEmpty(this.db, this.now(), options.seedMode ?? 'fresh');
  }

  close(): void {
    if (this.db.isOpen) this.db.close();
  }

  /** Changes whenever another connection commits; unaffected by this connection's own writes. */
  dataVersion(): number {
    return Number(this.db.prepare('PRAGMA data_version').get()!.data_version);
  }

  // -------------------------------------------------------------- Overview

  getOverview(): DashboardOverview {
    const profile = this.getProfile();
    const brokers = this.allBrokers();
    const aliases = this.allAliases();
    const breaches = this.allBreaches();
    const monitoring = this.getMonitoringSettings();
    const now = this.now();

    const brokersByStatus = Object.fromEntries(
      BROKER_STATUSES.map((status) => [status, brokers.filter((b) => b.status === status).length]),
    ) as DashboardOverview['brokersByStatus'];
    const brokersByCategory = Object.fromEntries(
      BROKER_CATEGORIES.map((category) => {
        const inCategory = brokers.filter((b) => b.category === category);
        return [
          category,
          {
            total: inCategory.length,
            open: inCategory.filter(isOpen).length,
            resolved: inCategory.filter(isResolved).length,
          },
        ];
      }),
    ) as DashboardOverview['brokersByCategory'];

    const open = brokers.filter(isOpen);
    const fieldCounts = new Map<string, number>();
    // Skipped listings are still online, so they count here.
    for (const field of brokers.filter((b) => !isResolved(b)).flatMap((b) => b.exposedFields)) {
      fieldCounts.set(field, (fieldCounts.get(field) ?? 0) + 1);
    }

    // Requests not sent yet are assumed to start now.
    const completionTimes = open.map((b) =>
      b.estimatedCompletionAt
        ? Math.max(Date.parse(b.estimatedCompletionAt), now.getTime())
        : addDays(now, b.avgRemovalDays).getTime(),
    );

    const removable = brokers.filter(isRemovable);

    return {
      isProfileConfigured: profile.isConfigured,
      isDemoMode: profile.isDemo,
      ...computePrivacyScore({ profile, brokers, aliases, breaches, callGuard: this.callGuardSettings() }),
      totalBrokers: brokers.length,
      brokersByStatus,
      brokersByCategory,
      basicOpenCount: removable.filter((b) => b.removalTier === 'basic').length,
      sensitiveOpenCount: brokers.filter(
        (b) => b.removalTier === 'sensitive' && (isRemovable(b) || b.status === 'action_required'),
      ).length,
      skippedBrokersCount: brokersByStatus.skipped,
      exposedFieldCounts: [...fieldCounts]
        .map(([field, count]) => ({ field, count }))
        .sort((a, b) => b.count - a.count || a.field.localeCompare(b.field)),
      removalTrend: { weekly: this.trend(8, 7), daily: this.trend(30, 1) },
      estimatedCompletionDate: completionTimes.length
        ? new Date(Math.max(...completionTimes)).toISOString()
        : null,
      recentActivity: this.recentActivity(aliases, breaches),
      actionRequiredCount: brokersByStatus.action_required,
      activeAliasesCount: aliases.filter((a) => a.status === 'active').length,
      unresolvedBreachesCount: breaches.filter((b) => b.status !== 'resolved').length,
      blockedSpamCount: this.count("SELECT COUNT(*) AS n FROM spam_events WHERE action = 'blocked'"),
      lastFullScanAt: monitoring.lastFullScanAt,
      nextScheduledScanAt: monitoring.nextScheduledScanAt,
    };
  }

  private trend(buckets: number, daysPerBucket: number): TrendPoint[] {
    const startOfTomorrow = Math.floor(this.now().getTime() / DAY_MS) * DAY_MS + DAY_MS;
    const start = startOfTomorrow - buckets * daysPerBucket * DAY_MS;
    const points = Array.from({ length: buckets }, (_, i): TrendPoint => {
      const date = new Date(start + i * daysPerBucket * DAY_MS);
      return {
        date: date.toISOString().slice(0, 10),
        label: date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
        requested: 0,
        removed: 0,
        relisted: 0,
      };
    });
    const series = { removal_requested: 'requested', email_sent: 'requested', removal_confirmed: 'removed', relisted: 'relisted' } as const;
    const rows = this.db
      .prepare(
        `SELECT event_type, created_at FROM broker_events
         WHERE created_at >= ? AND event_type IN ('removal_requested', 'email_sent', 'removal_confirmed', 'relisted')`,
      )
      .all(new Date(start).toISOString());
    for (const row of rows) {
      const index = Math.floor((Date.parse(String(row.created_at)) - start) / (daysPerBucket * DAY_MS));
      const point = points[index];
      if (point) point[series[row.event_type as keyof typeof series]] += 1;
    }
    return points;
  }

  private recentActivity(aliases: CloakedAlias[], breaches: DarkWebBreach[], limit = 15): ActivityItem[] {
    const items: ActivityItem[] = [
      ...this.brokerEvents('ORDER BY e.created_at DESC, e.rowid DESC LIMIT ?', limit).map((e) => ({
        id: e.id,
        kind: 'broker' as const,
        entityId: e.brokerId,
        title: `${e.brokerName}: ${e.title}`,
        description: e.description,
        createdAt: e.createdAt,
      })),
      ...this.spamEvents(limit).map((e) => ({
        id: e.id,
        kind: 'spam' as const,
        entityId: e.id,
        title: `${e.kind === 'call' ? 'Call' : 'Text'} ${e.action}: ${e.callerLabel}`,
        description: e.reason,
        createdAt: e.createdAt,
      })),
      ...breaches.map((b) => ({
        id: `activity_${b.id}`,
        kind: 'breach' as const,
        entityId: b.id,
        title: `Breach found: ${b.sourceName}`,
        description: `Exposed: ${b.exposedDataTypes.join(', ')}`,
        createdAt: b.discoveredAt,
      })),
      ...aliases.map((a) => ({
        id: `activity_${a.id}`,
        kind: 'alias' as const,
        entityId: a.id,
        title: `Alias created: ${a.label}`,
        description: a.email,
        createdAt: a.createdAt,
      })),
    ];
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
  }

  // -------------------------------------------------------------- Profile

  getProfile(): ProtectedProfile {
    return profileFromRow(this.singleton('profile'));
  }

  /**
   * Saves the user's own details, which also ends demo mode. Any one name, email, phone or address is enough
   * to set up the profile, and one must remain.
   */
  updateProfile(input: ProfileUpdate): ProtectedProfile {
    const update = parse(profileUpdateSchema, input);
    return this.write(() => this.saveProfile(update));
  }

  /** Call inside `write`, with a parsed update. */
  private saveProfile(update: ProfileUpdate): ProtectedProfile {
    const profile: ProtectedProfile = {
      ...this.getProfile(),
      ...defined(update),
      isConfigured: true,
      isDemo: false,
      updatedAt: this.timestamp(),
    };
    profile.ssnLast4 ||= undefined;
    profile.driversLicenseState ||= undefined;
    profile.driversLicenseLast4 ||= undefined;
    if (!primaryIdentifier(profile)) {
      throw new ValidationError(
        'Enter at least one full name, email address, phone number or postal address, so that scans can match listings to you.',
      );
    }
    upsert(this.db, 'profile', profileToRow(profile));

    for (const broker of this.allBrokers()) {
      // What a live page showed does not change with the profile. The next check brings it up to date.
      if (!broker.exposedFields.length || broker.lastCheckOutcome) continue;
      refreshListing(broker, profile);
      this.storeBroker(broker);
    }
    return profile;
  }

  private requireConfiguredProfile(): ProtectedProfile {
    const profile = this.getProfile();
    if (!profile.isConfigured) {
      throw new ConflictError(
        'Complete your Protected Profile with your personal info before running scans or requesting removals.',
      );
    }
    return profile;
  }

  /** Erases everything, including settings and aliases, and starts over with an empty profile. */
  resetToFresh(): ProtectedProfile {
    this.write(() => {
      clearAllTables(this.db);
      seedFresh(this.db, this.now());
    });
    return this.getProfile();
  }

  /** Erases everything, including settings and aliases, and loads the fictional sample data. */
  loadDemoData(): DashboardOverview {
    this.write(() => {
      clearAllTables(this.db);
      seedDemo(this.db, this.now());
    });
    return this.getOverview();
  }

  // -------------------------------------------------------------- Brokers

  listBrokers(filter: BrokerFilter = {}): DataBroker[] {
    const { search, status, category, riskLevel, removalTier, priority, linkStatus, caDropEligible, pageChangedOnly } = parse(
      brokerFilterSchema,
      filter,
    );
    const statuses = status === undefined ? undefined : [status].flat();
    return this.allBrokers()
      .filter(
        (b) =>
          (!statuses || statuses.includes(b.status)) &&
          (!category || b.category === category) &&
          (!riskLevel || b.riskLevel === riskLevel) &&
          (!removalTier || b.removalTier === removalTier) &&
          (!priority || b.priority === priority) &&
          (!linkStatus || b.linkStatus === linkStatus) &&
          (caDropEligible === undefined || b.caDropEligible === caDropEligible) &&
          (!pageChangedOnly || b.pageChangeSummary !== undefined) &&
          matches(search, b.name, b.domain, b.notes),
      )
      .sort(byAttention);
  }

  getBrokerDetail(brokerId: string): BrokerDetailResponse {
    const broker = this.broker(brokerId);
    const profile = this.getProfile();
    const registryOptOutUrl = getKnownOptOutUrl(broker);
    const contact = this.optOutContact(profile);
    return {
      broker,
      ...this.linksFor(broker, profile),
      registryOptOutUrl,
      domainTrust: checkDomainTrust(broker.domain, { url: registryOptOutUrl, email: broker.privacyEmail }),
      ...contact,
      events: this.brokerEvents('WHERE e.broker_id = ? ORDER BY e.created_at DESC, e.rowid DESC', broker.id),
      optOutLetter: buildOptOutLetter(broker, profile, this.now(), aliasOf(contact)),
    };
  }

  /** With `openHomepageFirst`, the user finds the opt-out page from the broker's own footer. */
  private linksFor(broker: DataBroker, query: LookupQuery | ProtectedProfile): BrokerLinks {
    const links = getBrokerLinks(broker, query);
    return this.getSafetySettings().openHomepageFirst ? { ...links, optOutUrl: `https://${broker.domain}` } : links;
  }

  /** Falls back to the first active alias when the chosen one is gone or no longer active, and to the profile without any. */
  private optOutContact(profile: ProtectedProfile): OptOutContact {
    const { useAliasForOptOuts, optOutAliasId } = this.getSafetySettings();
    if (useAliasForOptOuts) {
      const active = this.allAliases().filter((a) => a.status === 'active');
      const alias = active.find((a) => a.id === optOutAliasId) ?? active[0];
      if (alias) return { optOutReplyEmail: alias.email, usingAliasEmail: true };
    }
    return { optOutReplyEmail: profile.emails[0], usingAliasEmail: false };
  }

  /** Refuses to contact a broker that is not known to list the user, unless the user has turned this guardrail off. */
  private requireConfirmedListing({ name, status }: DataBroker): void {
    if (this.getSafetySettings().confirmedListingsOnly && UNCONFIRMED.includes(status)) {
      if (status === 'defunct') {
        throw new ConflictError(
          `Confirmed Listings Only is enabled — ${name} is marked defunct, and whoever has its domain now should not get your details. Change its status first if it is back.`,
        );
      }
      throw new ConflictError(
        'Confirmed Listings Only is enabled — verify that this broker actually lists your info before sending an opt-out, or turn off this guardrail in Settings.',
      );
    }
  }

  addCustomBroker(input: CustomBrokerInput): DataBroker {
    const {
      notes,
      exposedFields: fields,
      requiredInfoToRemove = CUSTOM_REQUIRED_INFO,
      removalTier: tier,
      sharingRiskNote,
      ...rest
    } = parse(customBrokerSchema, input);
    const removalTier = tier ?? (asksForSensitiveInfo(requiredInfoToRemove) ? 'sensitive' : 'basic');
    return this.write(() => {
      const profile = this.getProfile();
      const exposedFields = fields ?? exposedFieldsFor(rest, profile);
      const existing = this.allBrokers().find((b) => b.domain === rest.domain);
      if (existing) throw new ConflictError(`${rest.domain} is already tracked as ${existing.name} (${existing.id})`);
      const broker: DataBroker = {
        ...rest,
        id: newId('brk'),
        status: 'exposed',
        avgRemovalDays: DEFAULT_REMOVAL_DAYS,
        removalTier,
        requiredInfoToRemove,
        sharingRiskNote: sharingRiskNote ?? CUSTOM_SHARING_NOTE[removalTier],
        asksMoreThanExposed: asksMoreThanExposed(requiredInfoToRemove, exposedFields),
        exposedFields,
        exposedDataPreview: previewExposure(exposedFields, profile),
        lastScannedAt: this.timestamp(),
        reappearanceCount: 0,
        isCustom: true,
        notes: notes || undefined,
        hasPublicSearch: true,
        requiresCaptcha: false,
        requiresId: false,
        requiresPhone: false,
        chargesFee: false,
        ...editorialDefaults(rest),
        linkStatus: 'unknown',
        submittedEmails: [],
      };
      this.saveBroker(broker, 'custom_added', 'Added by you', `${broker.domain} was added to your watch list`);
      return broker;
    });
  }

  /**
   * Requests one removal. A skipped broker can be requested too, in case the user changes their mind, and so can
   * a sensitive one that waits for a verification, once the user agrees to share what it asks for. One without a
   * confirmed listing can be requested only while `confirmedListingsOnly` is off.
   */
  requestRemoval(brokerId: string, input: RequestRemovalInput = {}): DataBroker {
    const { confirmSensitiveSharing } = parse(requestRemovalSchema, input);
    return this.write(() => {
      this.requireConfiguredProfile();
      const broker = this.broker(brokerId);
      this.requireConfirmedListing(broker);
      const isWaiting = broker.status === 'action_required' && broker.removalTier === 'sensitive';
      const isRequestable = isRemovable(broker) || broker.status === 'skipped' || UNCONFIRMED.includes(broker.status);
      if (!isRequestable && !isWaiting) {
        throw new ConflictError(`Cannot request removal from ${broker.name}: ${this.notRemovableReason(broker)}`);
      }
      if (broker.removalTier === 'sensitive' && !confirmSensitiveSharing) throw this.needsConfirmation(broker);
      return this.submitRemoval(broker);
    });
  }

  private needsConfirmation({ name, requiredInfoToRemove }: DataBroker): ConflictError {
    return new ConflictError(
      `${name} requires private info (${requiredInfoToRemove.join(', ')}) to remove. Review the safety tradeoff and confirm before proceeding.`,
    );
  }

  /** Records that the user would rather stay listed than share what the broker asks for. */
  skipBroker(brokerId: string, input: SkipBrokerInput = {}): DataBroker {
    const { reason } = parse(skipBrokerSchema, input);
    return this.write(() => {
      const broker = this.broker(brokerId);
      if (!SKIPPABLE.includes(broker.status)) {
        throw new ConflictError(`Cannot skip ${broker.name}: there is no open listing or request (status: ${broker.status})`);
      }
      this.setStatus(broker, 'skipped');
      // The event always has the reason; a note the user wrote is not replaced.
      if (reason) broker.notes ??= reason;
      this.saveBroker(
        broker,
        'skipped_sharing',
        'Skipped by you',
        reason || `You chose not to share more information with ${broker.name}`,
      );
      return broker;
    });
  }

  /**
   * Requests removal of every exposed or relisted broker that matches the input. Brokers that ask for
   * private information are returned in `skippedSensitive` instead, unless `includeSensitive` is true.
   */
  bulkRemoveExposed(input: BulkRemovalInput = {}): BulkRemovalResult {
    const { brokerIds, category, riskLevel, includeSensitive } = parse(bulkRemovalSchema, input);
    return this.write(() => {
      this.requireConfiguredProfile();
      const skipped: BulkRemovalResult['skipped'] = [];
      let candidates = this.allBrokers();
      if (brokerIds) {
        const byId = new Map(candidates.map((b) => [b.id, b]));
        candidates = [...new Set(brokerIds)].flatMap((id) => {
          const broker = byId.get(id);
          if (!broker) skipped.push({ brokerId: id, reason: 'broker not found' });
          else if (!isRemovable(broker)) skipped.push({ brokerId: id, reason: this.notRemovableReason(broker) });
          return broker ?? [];
        });
      }
      const matching = candidates.filter(
        (b) => isRemovable(b) && (!category || b.category === category) && (!riskLevel || b.riskLevel === riskLevel),
      );
      const isHeldBack = (b: DataBroker) => b.removalTier === 'sensitive' && !includeSensitive;
      const skippedSensitive = matching.filter(isHeldBack);
      const submitted = matching.filter((b) => !isHeldBack(b)).map((b) => this.submitRemoval(b));
      return { submittedCount: submitted.length, submitted, skippedSensitive, skipped };
    });
  }

  completeVerification(brokerId: string, input: VerificationInput = {}): DataBroker {
    const { confirmationCode, note } = parse(verificationSchema, input);
    return this.write(() => {
      this.requireConfiguredProfile();
      const broker = this.broker(brokerId);
      if (broker.status !== 'action_required') {
        throw new ConflictError(`${broker.name} is not waiting for a verification (status: ${broker.status})`);
      }
      const details = [
        'You completed the verification step.',
        confirmationCode && `Confirmation code: ${confirmationCode}.`,
        note,
      ];
      this.setStatus(broker, 'in_progress');
      this.saveBroker(broker, 'verification_completed', 'Verification completed', details.filter(Boolean).join(' '));
      return broker;
    });
  }

  /** Searches the live site of one broker, whatever its status, and saves what it shows. */
  async rescanBroker(brokerId: string): Promise<BrokerRescanResult> {
    const profile = this.requireConfiguredProfile();
    const result = await checkBrokerLive(this.broker(brokerId), profile, { fetchImpl: this.fetchImpl });
    return this.write(() => {
      this.requireSameProfile(profile);
      const broker = this.broker(brokerId);
      const previousStatus = broker.status;
      const message = this.applyLiveCheck(broker, result);
      const statusChanged = broker.status !== previousStatus;
      if (!statusChanged) this.saveBroker(broker, 'rescan_completed', 'Live site checked', result.note);
      else if (isRemovable(broker)) this.autoSubmit([broker]);
      return { broker, previousStatus, statusChanged, message };
    });
  }

  /** Results for one profile must not be saved to another, such as after a reset during a scan. */
  private requireSameProfile(profile: ProtectedProfile): void {
    if (JSON.stringify(this.getProfile()) !== JSON.stringify(profile)) {
      throw new ConflictError('Your profile changed while the sites were being checked. Run the check again.');
    }
  }

  /**
   * Saves the outcome of a live check and returns a description of it. The status changes only as far as the page
   * proves something, and only a change is recorded in the timeline.
   */
  private applyLiveCheck(broker: DataBroker, result: LiveCheckResult): string {
    const { name, status, lastCheckOutcome } = broker;
    const { outcome, note, checkedUrl, matchedFields = [], matchedPreview = {} } = result;
    broker.lastScannedAt = this.timestamp();

    // The user has seen the site, which outweighs a page that showed nothing or did not load.
    const isSettledByUser = lastCheckOutcome === 'user_verified' && (isRemovable(broker) || status === 'clear' || status === 'defunct');
    if (isSettledByUser && outcome !== 'exposed') {
      this.storeBroker(broker);
      return `${name}: your own check still stands. The automatic check says: ${note}`;
    }

    broker.lastCheckOutcome = outcome;
    broker.lastCheckNote = note;
    broker.checkedUrl = checkedUrl;

    if (outcome === 'exposed') {
      broker.exposedFields = matchedFields;
      broker.exposedDataPreview = matchedPreview;
      if (status === 'removed') {
        this.relist(broker);
        return `${name} has published your data again`;
      }
      if (status === 'unscanned' || status === 'clear' || status === 'manual_check' || status === 'defunct') {
        this.expose(broker);
        return `Found a listing on ${name}`;
      }
      this.storeBroker(broker);
      return `Your data is still listed on ${name}`;
    }

    if (outcome === 'clear') {
      if (status === 'in_progress') {
        this.confirmRemoval(broker);
        return `Your listing on ${name} is gone`;
      }
      if (SCANNABLE.includes(status) && status !== 'clear') {
        this.setStatus(broker, 'clear');
        this.saveBroker(broker, 'rescan_completed', 'No listing found', note);
      } else {
        this.storeBroker(broker);
      }
      return `No listing found on ${name}`;
    }

    // A `clear` that no live check has backed up was only a guess.
    const isUnknown = status === 'unscanned' || (status === 'clear' && lastCheckOutcome === undefined);
    if (isUnknown) {
      this.setStatus(broker, 'manual_check');
      this.saveBroker(broker, 'manual_check_required', 'Manual check needed', note);
    } else {
      this.storeBroker(broker);
    }
    return `${name} could not be checked automatically: ${note}`;
  }

  /** Marks a broker defunct when a check proved its domain dead and nothing is at stake. Says whether it did. */
  private autoMarkDefunct(broker: DataBroker, reason: string | undefined, seen: Partial<DataBroker> = {}): boolean {
    if (!reason || !AUTO_DEFUNCT.includes(broker.status)) return false;
    Object.assign(broker, seen);
    this.setStatus(broker, 'defunct');
    broker.lastCheckOutcome = 'unreachable';
    broker.lastCheckNote = reason;
    this.saveBroker(broker, 'status_changed', 'Auto-marked defunct', reason);
    return true;
  }

  /** Records what the user saw on the broker's site, or did there. */
  recordManualCheck(brokerId: string, input: ManualCheckInput): DataBroker {
    const { verdict, note, matchedPreview, keepStatus, email, ...seen } = parse(manualCheckSchema, input);
    const matchedFields = seen.matchedFields ?? (matchedPreview && Object.keys(matchedPreview));
    return this.write(() => {
      const profile = this.requireConfiguredProfile();
      const broker = this.broker(brokerId);
      const isExposed = verdict === 'exposed';
      if (isExposed && keepStatus && !isOpen(broker)) {
        throw new ConflictError(`${broker.name} has no open listing on record, so there are no details to update.`);
      }
      // The listing is known already, and only what it shows is news.
      const isEdit = isExposed && (keepStatus || (matchedFields !== undefined && isRemovable(broker)));
      const isBack = isExposed && !isEdit && (broker.status === 'removed' || broker.status === 'relisted');
      if (isBack && broker.status === 'removed') this.setStatus(broker, 'relisted');
      else if (!isBack && !isEdit) this.setStatus(broker, verdict);
      if (matchedFields && verdict !== 'clear' && verdict !== 'defunct') {
        broker.exposedFields = [...new Set(matchedFields)];
        broker.exposedDataPreview = matchedPreview ?? previewExposure(broker.exposedFields, profile);
      }
      broker.checkedUrl ??= getBrokerLinks(broker, profile).lookupUrl;
      if (isEdit) {
        const description = `You recorded what the site shows: ${broker.exposedFields.join(', ') || 'no details'}.`;
        const lastNote = broker.lastCheckOutcome === 'user_verified' ? broker.lastCheckNote : undefined;
        this.markUserVerified(broker, note ?? lastNote ?? VERDICT_EVENTS.exposed.description);
        this.saveBroker(broker, 'note_updated', 'Exposed details updated', note ? `${description} ${note}` : description);
        return broker;
      }
      const { type, title, description } = VERDICT_EVENTS[verdict];
      this.markUserVerified(broker, note ?? description);
      const submitted = verdict === 'in_progress' ? email : undefined;
      if (submitted) this.storeSubmissions(broker, [submitted], 'guided_form');
      this.saveBroker(
        broker,
        isBack ? 'relisted' : type,
        title,
        [description, note, submitted && `Email submitted: ${submitted}`].filter(Boolean).join(' '),
      );
      return broker;
    });
  }

  /** Records that an email address was submitted to the broker. Another time only updates when and how. */
  recordEmailSubmission(brokerId: string, input: EmailSubmissionInput): DataBroker {
    const { email, method } = parse(emailSubmissionSchema, input);
    return this.write(() => {
      const broker = this.broker(brokerId);
      this.storeSubmissions(broker, [email], method);
      // Not `email_sent`, which the trend counts as a request of its own.
      this.saveBroker(broker, 'status_changed', 'Email submitted', `Submitted ${email} ${SUBMISSION_METHOD_WORDS[method]}`);
      return broker;
    });
  }

  /** Takes back a submission. Nothing happens if there is none. */
  removeEmailSubmission(brokerId: string, email: string): DataBroker {
    const submitted = parse(submittedEmailSchema, email);
    return this.write(() => {
      const broker = this.broker(brokerId);
      const { changes } = this.db
        .prepare('DELETE FROM broker_email_submissions WHERE broker_id = ? AND email = ?')
        .run(broker.id, submitted);
      if (!changes) return broker;
      broker.submittedEmails = this.submissionsOf(broker.id);
      this.saveBroker(broker, 'status_changed', 'Email unmarked', `${submitted} no longer counts as submitted`);
      return broker;
    });
  }

  /** Expects addresses that were validated, or that come from the profile or an alias. */
  private storeSubmissions(broker: DataBroker, emails: string[], method: EmailSubmissionMethod): void {
    const statement = this.db.prepare(
      `INSERT INTO broker_email_submissions (broker_id, email, submitted_at, method) VALUES (?, ?, ?, ?)
       ON CONFLICT(broker_id, email) DO UPDATE SET submitted_at = excluded.submitted_at, method = excluded.method`,
    );
    for (const email of emails) statement.run(broker.id, normalizeEmail(email), this.timestamp(), method);
    broker.submittedEmails = this.submissionsOf(broker.id);
  }

  private markUserVerified(broker: DataBroker, note: string): void {
    broker.lastScannedAt = this.timestamp();
    broker.lastCheckOutcome = 'user_verified';
    broker.lastCheckNote = note;
  }

  /** Corrects a status by hand or edits the note. */
  updateBroker(brokerId: string, input: BrokerUpdate): DataBroker {
    const { status, notes } = parse(brokerUpdateSchema, input);
    return this.write(() => {
      const broker = this.broker(brokerId);
      if (notes !== undefined && notes !== (broker.notes ?? '')) {
        broker.notes = notes || undefined;
        this.saveBroker(broker, 'note_updated', notes ? 'Note updated' : 'Note cleared', notes || 'The note was removed');
      }
      if (status && status !== broker.status) {
        // Queueing is what requestRemoval does, and it must not be a way around its safeguards.
        if (status === 'queued') this.requireConfirmedListing(broker);
        if (status === 'queued' && broker.removalTier === 'sensitive') throw this.needsConfirmation(broker);
        const from = broker.status;
        this.setStatus(broker, status);
        if (status === 'exposed' || status === 'clear' || status === 'defunct') this.markUserVerified(broker, 'Set by you');
        this.saveBroker(broker, 'status_changed', 'Status changed', `Changed by hand from ${from} to ${status}`);
      }
      return broker;
    });
  }

  /** Advances the oldest pending requests as if the brokers had replied. */
  simulateBrokerResponses(input: SimulateResponsesInput = {}): SimulateResponsesResult {
    const { count } = parse(simulateResponsesSchema, input);
    return this.write(() => {
      this.requireConfiguredProfile();
      const pending = this.allBrokers()
        .filter((b) => b.status === 'queued' || b.status === 'in_progress')
        .sort((a, b) => (a.requestSentAt ?? '').localeCompare(b.requestSentAt ?? ''))
        .slice(0, count);

      const acknowledged: DataBroker[] = [];
      const removed: DataBroker[] = [];
      const actionRequired: DataBroker[] = [];
      for (const broker of pending) {
        if (broker.status === 'queued') {
          this.setStatus(broker, 'in_progress');
          this.saveBroker(broker, 'broker_acknowledged', 'Request acknowledged', `${broker.name} is processing the request`);
          acknowledged.push(broker);
        } else if (this.chance(broker.optOutMethod === 'manual_verification' ? 0.4 : 0.15)) {
          this.setStatus(broker, 'action_required');
          this.saveBroker(broker, 'action_required', 'Your action is needed', broker.actionRequiredReason!);
          actionRequired.push(broker);
        } else {
          this.confirmRemoval(broker);
          removed.push(broker);
        }
      }
      return {
        processedCount: pending.length,
        acknowledged,
        removed,
        actionRequired,
        summary: pending.length
          ? `Simulated ${plural(pending.length, 'broker response')}: ${removed.length} removed, ${acknowledged.length} acknowledged, ${actionRequired.length} need your action`
          : 'No removal requests are pending',
      };
    });
  }

  // -------------------------------------------------------------- Broker registry

  getRegistrySyncStatus(): RegistrySyncStatus {
    const row = this.db.prepare('SELECT * FROM registry_sync_state WHERE id = ?').get(SINGLETON_ID);
    const sourceUrl = row ? String(row.source_url) : REGISTRY_RAW_URL;
    return {
      sourceRepo: row ? String(row.source_repo) : REGISTRY_REPO,
      sourceUrl,
      license: row ? String(row.license) : REGISTRY_LICENSE,
      lastSyncedAt: row ? String(row.last_synced_at) : null,
      source: row ? (sourceUrl === REGISTRY_BUNDLED_URL ? 'bundled' : 'github') : null,
      totalBrokers: this.count('SELECT COUNT(*) AS n FROM brokers'),
      registryBrokers: this.count('SELECT COUNT(*) AS n FROM brokers WHERE registry_source IS NOT NULL'),
      lastAdded: Number(row?.last_added ?? 0),
      lastUpdated: Number(row?.last_updated ?? 0),
      usedFallback: row?.used_fallback === 1,
      datasetVersion: (row?.dataset_version as string | null | undefined) ?? null,
      contentHash: (row?.content_hash as string | null | undefined) ?? null,
      hashVerified: row?.hash_verified === 1,
      authoredCount: Number(row?.authored_count ?? 0),
      backlogCount: Number(row?.backlog_count ?? 0),
      unverifiedCount: Number(row?.unverified_count ?? 0),
    };
  }

  /**
   * Adds every broker of the open-source registry that is not tracked yet, and refreshes `REGISTRY_COLUMNS` of the
   * others. Falls back to the bundled copy when GitHub does not deliver, and says so. Data that does not match its
   * published hash is refused instead, because the user should know about that.
   */
  async syncBrokerRegistry(input: RegistrySyncInput = {}): Promise<RegistrySyncResult> {
    const { source: requested, expectedFingerprint } = parse(registrySyncSchema, input);
    const { registry, source, failure } = await this.loadRegistry(requested);
    const { brokers, skippedCount, dataset } = registry;
    const usedFallback = failure !== undefined;
    if (expectedFingerprint && expectedFingerprint !== registryFingerprint(registry)) {
      throw new ConflictError(
        'The registry is not the one you previewed any more, so nothing was imported. Preview the changes again.',
      );
    }

    return this.write(() => {
      const tracked = this.brokerRowsByDomain();
      const refresh = this.db.prepare(
        `UPDATE brokers SET ${REGISTRY_COLUMNS.map((column) => `${column} = :${column}`).join(', ')} WHERE domain = :domain`,
      );
      const forgetSnapshots = this.db.prepare('DELETE FROM opt_out_snapshots WHERE broker_id = ?');
      let updatedCount = 0;
      for (const entry of brokers) {
        const current = tracked.get(entry.domain);
        if (current) {
          // Another page is not a changed page.
          if (replacesOptOutUrl(current, entry)) forgetSnapshots.run(current.id!);
          refresh.run({ ...refreshedColumns(current, entry), domain: entry.domain });
          updatedCount++;
        } else {
          upsert(this.db, 'brokers', brokerToRow(newRegistryBroker(entry)));
        }
      }

      const addedCount = brokers.length - updatedCount;
      const totalBrokers = this.count('SELECT COUNT(*) AS n FROM brokers');
      const syncedAt = this.timestamp();
      upsert(this.db, 'registry_sync_state', {
        id: SINGLETON_ID,
        source_repo: REGISTRY_REPO,
        source_url: source === 'github' ? REGISTRY_RAW_URL : REGISTRY_BUNDLED_URL,
        license: REGISTRY_LICENSE,
        last_synced_at: syncedAt,
        total_brokers: totalBrokers,
        last_added: addedCount,
        last_updated: updatedCount,
        used_fallback: usedFallback ? 1 : 0,
        dataset_version: dataset.datasetVersion,
        content_hash: dataset.contentHash,
        hash_verified: dataset.hashVerified ? 1 : 0,
        authored_count: dataset.authoredCount,
        backlog_count: dataset.backlogCount,
        unverified_count: dataset.unverifiedCount,
      });
      const origin =
        source === 'github'
          ? `Synced ${plural(brokers.length, 'broker')} from GitHub (${REGISTRY_REPO})`
          : `${usedFallback ? `GitHub could not be used (${failure}), so the bundled offline copy was imported instead` : 'Imported the bundled offline copy'}: ${plural(brokers.length, 'broker')} from ${REGISTRY_REPO}`;
      return {
        addedCount,
        updatedCount,
        skippedCount,
        totalBrokers,
        source,
        usedFallback,
        sourceRepo: REGISTRY_REPO,
        syncedAt,
        ...dataset,
        summary: [
          `${origin}. ${addedCount} added, ${updatedCount} updated, ${totalBrokers} tracked in total`,
          skippedCount > 0 && `${plural(skippedCount, 'unreadable entry', 'unreadable entries')} left out`,
          'Your statuses, notes and removal history were not changed',
        ]
          .filter(Boolean)
          .join('. '),
      };
    });
  }

  private async loadRegistry(
    requested: RegistrySource,
  ): Promise<{ registry: LoadedRegistry; source: RegistrySource; /** Why GitHub could not be used. */ failure?: string }> {
    if (requested === 'bundled') return { registry: await loadBundledRegistry(), source: 'bundled' };
    try {
      return { registry: await fetchGitHubRegistry(this.fetchImpl), source: 'github' };
    } catch (error) {
      if (error instanceof RegistryIntegrityError) throw error;
      const failure = error instanceof Error ? error.message : String(error);
      return { registry: await loadBundledRegistry(), source: 'bundled', failure };
    }
  }

  private brokerRowsByDomain(): Map<string, Row> {
    return new Map(this.db.prepare('SELECT * FROM brokers').all().map((row) => [String(row.domain), row]));
  }

  /** Works out what `syncBrokerRegistry` would change, by the same rules, and saves nothing. */
  async previewRegistrySync(input: RegistryPreviewInput = {}): Promise<RegistrySyncPreview> {
    const { source } = parse(registryPreviewSchema, input);
    const { registry, failure } = await this.loadRegistry(source);
    const { brokers } = registry;
    const tracked = this.brokerRowsByDomain();

    const added: RegistryBroker[] = [];
    const urlChanges: RegistrySyncPreview['urlChanges'] = [];
    const emailChanges: RegistrySyncPreview['emailChanges'] = [];
    const flags: RegistryCrossDomainFlag[] = [];
    /** Checks a link and an address that the sync would introduce. */
    const check = ({ domain, name }: RegistryBroker, isNew: boolean, optOutUrl?: string, privacyEmail?: string) => {
      const { warning, urlMismatch, emailMismatch } = checkDomainTrust(domain, { url: optOutUrl, email: privacyEmail });
      if (!warning) return;
      flags.push({
        domain,
        name,
        ...(urlMismatch && { optOutUrl }),
        ...(emailMismatch && { privacyEmail }),
        warning,
        isNew,
      });
    };

    let updatedCount = 0;
    for (const entry of brokers) {
      const current = tracked.get(entry.domain);
      if (!current) {
        added.push(entry);
        check(entry, true, entry.optOutUrl, entry.privacyEmail);
        continue;
      }
      const columns = refreshedColumns(current, entry);
      if (REGISTRY_COLUMNS.some((column) => columns[column] !== current[column])) updatedCount++;

      const before = brokerFromRow(current);
      const after = brokerFromRow({ ...current, ...(columns as Row) });
      const { domain, name } = before;
      // The page that the app opens, which for a starter broker can be known without the registry.
      const [oldUrl, newUrl] = [getKnownOptOutUrl(before), getKnownOptOutUrl(after)];
      const [oldEmail, newEmail] = [before.privacyEmail, after.privacyEmail];
      if (oldUrl !== newUrl) {
        const { warning } = checkDomainTrust(domain, { url: newUrl });
        urlChanges.push({ domain, name, oldUrl: oldUrl ?? null, newUrl: newUrl ?? null, ...(warning && { crossDomainWarning: warning }) });
      }
      if (oldEmail !== newEmail) {
        const { warning } = checkDomainTrust(domain, { email: newEmail });
        emailChanges.push({ domain, name, oldEmail: oldEmail ?? null, newEmail: newEmail ?? null, ...(warning && { crossDomainWarning: warning }) });
      }
      check({ ...entry, name }, false, oldUrl === newUrl ? undefined : newUrl, oldEmail === newEmail ? undefined : newEmail);
    }

    return {
      sourceRepo: REGISTRY_REPO,
      usedFallback: failure !== undefined,
      ...registry.dataset,
      fingerprint: registryFingerprint(registry),
      totalInRegistry: brokers.length,
      addedCount: added.length,
      updatedCount,
      unchangedCount: brokers.length - added.length - updatedCount,
      urlChanges,
      emailChanges,
      // A link that is swapped on a known broker is more suspicious than an odd one on a new broker.
      crossDomainFlags: flags.sort((a, b) => Number(a.isNew) - Number(b.isNew)),
      sampleAdded: added
        .slice(0, SAMPLE_SIZE)
        .map(({ domain, name, category, removalTier }) => ({ domain, name, category, removalTier })),
    };
  }

  // -------------------------------------------------------------- Opt-out links & pages

  /** The brokers named in the input, or else those in business with a known opt-out page that were left alone the longest. */
  private optOutTargets(
    input: OptOutCheckInput,
    lastCheckedAt: (broker: DataBroker) => string | undefined,
  ): { targets: DataBroker[]; remainingCount: number } {
    const { brokerIds, limit = brokerIds ? Infinity : DEFAULT_CHECK_LIMIT } = parse(optOutCheckSchema, input);
    const candidates = brokerIds
      ? [...new Set(brokerIds)].map((id) => this.broker(id))
      : this.allBrokers()
          .filter((b) => b.status !== 'defunct' && getKnownOptOutUrl(b))
          .sort(
            (a, b) =>
              (lastCheckedAt(a) ?? '').localeCompare(lastCheckedAt(b) ?? '') ||
              BROKER_PRIORITIES.indexOf(a.priority) - BROKER_PRIORITIES.indexOf(b.priority) ||
              a.name.localeCompare(b.name),
          );
    const targets = candidates.slice(0, limit);
    return { targets, remainingCount: candidates.length - targets.length };
  }

  /** Reads a broker again after its opt-out page was opened. Undefined if it is gone or has another page by now. */
  private brokerWithUrl(brokerId: string, url: string): DataBroker | undefined {
    const row = this.db.prepare('SELECT * FROM brokers WHERE id = ?').get(brokerId);
    const broker = row && brokerFromRow(row, this.submissionsOf(brokerId));
    return broker && getBrokerLinks(broker).optOutUrl === url ? broker : undefined;
  }

  /**
   * Opens opt-out links to see whether they work and where they lead, and marks brokers defunct whose domain is parked,
   * for sale or gone. Sends nothing about the user.
   */
  async checkOptOutLinks(input: OptOutCheckInput = {}): Promise<LinkCheckBatchResult> {
    const { targets, remainingCount } = this.optOutTargets(input, (b) => b.linkCheckedAt);
    const results = await checkOptOutLinkBatch(targets, { fetchImpl: this.fetchImpl });
    const checkedAt = this.timestamp();
    const autoDefunctCount = this.write(() => {
      let marked = 0;
      for (const { brokerId, url, linkStatus, linkHttpStatus, linkFinalUrl, linkRedirectWarning, defunctReason } of results) {
        const current = this.brokerWithUrl(brokerId, url);
        if (!current) continue;
        const broker = { ...current, linkStatus, linkHttpStatus, linkFinalUrl, linkRedirectWarning, linkCheckedAt: checkedAt };
        if (this.autoMarkDefunct(broker, defunctReason)) marked++;
        else this.storeBroker(broker);
      }
      return marked;
    });

    const count = (status: (typeof results)[number]['linkStatus']) => results.filter((r) => r.linkStatus === status).length;
    const counts = {
      okCount: count('ok'),
      redirectCount: count('redirect'),
      brokenCount: count('broken'),
      botBlockedCount: count('bot_blocked'),
      unreachableCount: count('unreachable'),
      // A parked domain has a warning as well, but counts as broken.
      untrustedRedirectCount: results.filter((r) => r.linkStatus === 'redirect' && r.linkRedirectWarning).length,
      autoDefunctCount,
    };
    return {
      checkedAt,
      checkedCount: results.length,
      ...counts,
      remainingCount,
      results,
      summary: [
        `Checked ${plural(results.length, 'opt-out link')}: ${counts.okCount} working`,
        `${counts.redirectCount} redirected (${counts.untrustedRedirectCount} to an untrusted domain)`,
        `${counts.brokenCount} broken`,
        `${counts.botBlockedCount} behind a bot check`,
        `${counts.unreachableCount} unreachable`,
        autoDefunctCount > 0 && `${autoDefunctCount} auto-marked defunct`,
        remainingCount > 0 && `${remainingCount} not checked this time`,
      ]
        .filter(Boolean)
        .join(', '),
    };
  }

  /**
   * Opens opt-out pages and compares each with how it looked when it could last be read. The first look only records
   * it. A bot check or an error is not compared, so that it neither counts as a change nor hides one.
   */
  async checkOptOutPageChanges(input: OptOutCheckInput = {}): Promise<PageMonitorBatchResult> {
    const lastLooks = new Map(
      this.db
        .prepare('SELECT broker_id, MAX(captured_at) AS at FROM opt_out_snapshots GROUP BY broker_id')
        .all()
        .map((row) => [String(row.broker_id), String(row.at)]),
    );
    const { targets, remainingCount } = this.optOutTargets(input, (b) => lastLooks.get(b.id));
    const captures = await captureOptOutPageBatch(targets, { fetchImpl: this.fetchImpl });
    const checkedAt = this.timestamp();
    const results = this.write(() =>
      captures.flatMap(({ broker: { id }, url, snapshot }) => {
        const broker = this.brokerWithUrl(id, url);
        return broker ? this.recordSnapshot(broker, url, snapshot, checkedAt) : [];
      }),
    );

    const count = (outcome: PageMonitorResult['outcome']) => results.filter((r) => r.outcome === outcome).length;
    const counts = {
      changedCount: count('changed'),
      baselineCount: count('baseline'),
      unchangedCount: count('unchanged'),
      botBlockedCount: count('bot_blocked'),
      unavailableCount: count('unavailable'),
    };
    return {
      checkedAt,
      checkedCount: results.length,
      ...counts,
      remainingCount,
      results,
      summary: [
        `Looked at ${plural(results.length, 'opt-out page')}: ${counts.changedCount} changed`,
        `${counts.unchangedCount} unchanged`,
        `${counts.baselineCount} recorded for the first time`,
        `${counts.botBlockedCount} behind a bot check`,
        `${counts.unavailableCount} not available`,
        remainingCount > 0 && `${remainingCount} not looked at this time`,
      ]
        .filter(Boolean)
        .join(', '),
    };
  }

  /** Compares a snapshot with the last comparable one, and saves it. Call inside `write`. */
  private recordSnapshot(broker: DataBroker, url: string, snapshot: OptOutSnapshot, capturedAt: string): PageMonitorResult {
    const result = { brokerId: broker.id, brokerName: broker.name, url, snapshot };
    const nothing = { changed: false, isBaseline: false, changeKinds: [], changes: [] };
    const save = () => upsert(this.db, 'opt_out_snapshots', snapshotToRow(snapshot, newId('snp'), broker.id, capturedAt));

    // Of the looks that failed, only the last is kept, to know when it was.
    this.db.prepare(`DELETE FROM opt_out_snapshots WHERE broker_id = ? AND NOT (${COMPARABLE_SQL})`).run(broker.id);
    if (!isComparable(snapshot)) {
      save();
      return { ...result, ...nothing, outcome: snapshot.botBlocked ? 'bot_blocked' : 'unavailable' };
    }

    const previous = this.db
      .prepare(
        `SELECT * FROM opt_out_snapshots WHERE broker_id = ? AND ${COMPARABLE_SQL} ORDER BY captured_at DESC, rowid DESC LIMIT 1`,
      )
      .get(broker.id);
    if (!previous) {
      save();
      return { ...result, ...nothing, outcome: 'baseline', isBaseline: true };
    }
    const { changeKinds, changes } = compareSnapshots(broker.domain, snapshotFromRow(previous), snapshot);
    if (!changes.length) {
      this.db.prepare('UPDATE opt_out_snapshots SET captured_at = ? WHERE id = ?').run(capturedAt, previous.id!);
      return { ...result, ...nothing, outcome: 'unchanged' };
    }
    save();
    // What the user has not reviewed yet stays in the summary.
    const pending = broker.pageChangeSummary?.split('. ') ?? [];
    broker.pageChangedAt = capturedAt;
    broker.pageChangeSummary = [...new Set([...changes, ...pending])].join('. ').slice(0, MAX_CHANGE_SUMMARY);
    this.saveBroker(broker, 'page_changed', 'Opt-out page changed', changes.join('. '));
    return { ...result, outcome: 'changed', changed: true, isBaseline: false, changeKinds, changes };
  }

  /** Clears the alert about a changed opt-out page. `pageChangedAt` and the timeline still tell when it was. */
  acknowledgePageChange(brokerId: string): DataBroker {
    return this.write(() => {
      const broker = this.broker(brokerId);
      broker.pageChangeSummary = undefined;
      this.storeBroker(broker);
      return broker;
    });
  }

  /** Removed listings by when the broker may have listed the user again, given its `readdDays`. */
  getRecheckSchedule(): RecheckScheduleResponse {
    const generatedAt = this.timestamp();
    const soon = addDays(this.now(), DUE_SOON_DAYS).toISOString();
    const due = this.allBrokers()
      .flatMap((broker) => (broker.nextRecheckDueAt ? { broker, at: broker.nextRecheckDueAt } : []))
      .sort((a, b) => a.at.localeCompare(b.at));
    const between = (matches: (at: string) => boolean) => due.filter(({ at }) => matches(at)).map(({ broker }) => broker);
    return {
      generatedAt,
      overdue: between((at) => at <= generatedAt),
      dueSoon: between((at) => at > generatedAt && at <= soon),
      upcoming: between((at) => at > soon),
    };
  }

  // -------------------------------------------------------------- Anti-honeypot safety

  getSafetySettings(): SafetySettings {
    const row = this.db.prepare('SELECT * FROM safety_settings WHERE id = ?').get(SINGLETON_ID);
    return row ? safetySettingsFromRow(row) : DEFAULT_SAFETY_SETTINGS;
  }

  updateSafetySettings(input: SafetySettingsUpdate): SafetySettings {
    const update = defined(parse(safetyUpdateSchema, input));
    return this.write(() => {
      if (update.optOutAliasId) {
        const { label, status } = this.find('aliases', aliasFromRow, update.optOutAliasId, 'alias');
        if (status !== 'active') throw new ConflictError(`${label} is ${status}. Choose an active alias.`);
      }
      const settings = { ...this.getSafetySettings(), ...update };
      upsert(this.db, 'safety_settings', safetySettingsToRow(settings));
      return settings;
    });
  }

  // -------------------------------------------------------------- Scans & monitoring

  /**
   * Finds the brokers that index one identifier, without contacting any of them. With `saveToProfile`, also adds
   * it to the profile, setting that up if needed.
   */
  quickLookup(input: QuickLookupInput): QuickLookupResult {
    const { kind, value, saveToProfile } = parse(quickLookupSchema, input);
    const isMatch = (b: DataBroker) => indexesIdentifier(b, kind);
    if (saveToProfile) {
      this.write(() => {
        if (this.getProfile().isDemo) {
          throw new ConflictError(
            'Demo data is loaded. Choose “Start Fresh with My Own Info” in the app before adding your own details, so that the two do not mix.',
          );
        }
        this.addIdentifier(kind, value);
      });
    }

    const matched = this.allBrokers().filter(isMatch).sort(byAttention);
    const basicBrokers = matched.filter((b) => b.removalTier === 'basic');
    const sensitiveBrokers = matched.filter((b) => b.removalTier === 'sensitive');
    const searchable = matched.filter((b) => b.hasPublicSearch).length;
    return {
      kind,
      value,
      savedToProfile: saveToProfile,
      totalMatched: matched.length,
      basicBrokers,
      sensitiveBrokers,
      links: Object.fromEntries(matched.map((b) => [b.id, this.linksFor(b, { kind, value })])),
      summary: [
        `${plural(matched.length, 'broker')} index ${LOOKUP_NOUNS[kind]}: ${basicBrokers.length} need only basic info for a removal, ${sensitiveBrokers.length} ask for private info`,
        `${searchable} have a public search. Nothing has been checked yet: run an exposure scan, or open the links`,
      ].join('. '),
    };
  }

  /** Adds a value to the profile unless it is already there. */
  private addIdentifier(kind: LookupKind, value: string): ProtectedProfile {
    const profile = this.getProfile();
    if (identifiersOf(profile, kind).some((known) => isSameIdentifier(kind, known, value))) return profile;
    const update: Record<LookupKind, ProfileUpdate> = {
      phone: { phones: [...profile.phones, value] },
      email: { emails: [...profile.emails, value] },
      name: profile.fullName ? { formerNames: [...profile.formerNames, value] } : { fullName: value },
      address: { addresses: [...profile.addresses, value] },
    };
    return this.saveProfile(parse(profileUpdateSchema, update[kind]));
  }

  /**
   * Searches the live sites of all brokers without a request in progress. What the pages show is saved at the end,
   * together, so a failure or a changed profile leaves everything as it was.
   */
  runExposureScan(options: { onProgress?: (progress: ScanProgressEvent) => void } = {}): Promise<ScanResult> {
    this.exposureScan ??= this.scanAll(options.onProgress).finally(() => {
      this.exposureScan = undefined;
    });
    return this.exposureScan;
  }

  private async scanAll(onProgress?: (progress: ScanProgressEvent) => void): Promise<ScanResult> {
    const profile = this.requireConfiguredProfile();
    const startedAt = this.timestamp();
    const targets = this.allBrokers().filter((b) => SCANNABLE.includes(b.status));
    const results = await runLiveScanBatch(targets, profile, { fetchImpl: this.fetchImpl, onProgress });

    return this.write(() => {
      this.requireSameProfile(profile);
      const newExposures: DataBroker[] = [];
      let autoDefunctCount = 0;
      // Exposures last, so that they come first in recent activity.
      const isExposed = (result: LiveCheckResult) => Number(result.outcome === 'exposed');
      for (const { broker, result } of this.currentBrokers(
        results.toSorted((a, b) => isExposed(a) - isExposed(b)),
        SCANNABLE,
      )) {
        const seen = { lastScannedAt: this.timestamp(), checkedUrl: result.checkedUrl };
        if (this.autoMarkDefunct(broker, result.defunctReason, seen)) {
          autoDefunctCount++;
          continue;
        }
        const wasRemovable = isRemovable(broker);
        this.applyLiveCheck(broker, result);
        if (isRemovable(broker) && !wasRemovable) newExposures.push(broker);
      }
      const autoSubmittedCount = this.autoSubmit(newExposures);
      const { nextScheduledScanAt } = this.recordScan({ full: true });

      const count = (outcome: LiveCheckResult['outcome']) => results.filter((r) => r.outcome === outcome).length;
      const counts = {
        verifiedClearCount: count('clear'),
        blockedByBotCheckCount: count('blocked_bot_check'),
        noPublicSearchCount: count('no_public_search'),
        unreachableCount: count('unreachable'),
        autoDefunctCount,
        openExposureCount: this.allBrokers().filter(isRemovable).length,
      };
      return {
        startedAt,
        completedAt: this.timestamp(),
        brokersScanned: targets.length,
        newExposures,
        ...counts,
        autoSubmittedCount,
        nextScheduledScanAt,
        summary: [
          `Went through ${plural(targets.length, 'broker')}: ${plural(newExposures.length, 'new exposure')}`,
          `${counts.verifiedClearCount} searched with no match`,
          `${counts.blockedByBotCheckCount} blocked by a bot check`,
          `${counts.noPublicSearchCount} without a search that can run automatically`,
          `${counts.unreachableCount} unreachable`,
          autoDefunctCount > 0 && `${autoDefunctCount} auto-marked defunct`,
          `${counts.openExposureCount} awaiting a removal request`,
        ]
          .filter(Boolean)
          .join(', '),
      };
    });
  }

  /** Reads the checked brokers again, leaving out those that were changed or deleted during the check. */
  private currentBrokers(
    results: LiveCheckResult[],
    statuses: BrokerStatus[],
  ): { broker: DataBroker; result: LiveCheckResult }[] {
    const byId = new Map(this.allBrokers().map((b) => [b.id, b]));
    return results.flatMap((result) => {
      const broker = byId.get(result.brokerId);
      return broker && statuses.includes(broker.status) ? { broker, result } : [];
    });
  }

  /** Searches the live sites of removed listings for data that has reappeared. */
  runRescanCheck(): Promise<RescanResult> {
    this.rescanCheck ??= this.recheckRemoved().finally(() => {
      this.rescanCheck = undefined;
    });
    return this.rescanCheck;
  }

  private async recheckRemoved(): Promise<RescanResult> {
    const profile = this.requireConfiguredProfile();
    const startedAt = this.timestamp();
    const removed = this.allBrokers().filter((b) => b.status === 'removed');
    const results = await runLiveScanBatch(removed, profile, { fetchImpl: this.fetchImpl });

    return this.write(() => {
      this.requireSameProfile(profile);
      const relisted: DataBroker[] = [];
      for (const { broker, result } of this.currentBrokers(results, ['removed'])) {
        this.applyLiveCheck(broker, result);
        if (isRemovable(broker)) relisted.push(broker);
      }
      const autoSubmittedCount = this.autoSubmit(relisted);
      const { nextScheduledScanAt } = this.recordScan({ full: false });
      const stillRemovedCount = results.filter((r) => r.outcome === 'clear').length;
      const unverifiedCount = results.filter((r) => r.outcome !== 'clear' && r.outcome !== 'exposed').length;
      return {
        startedAt,
        completedAt: this.timestamp(),
        brokersChecked: removed.length,
        stillRemovedCount,
        unverifiedCount,
        relisted,
        autoSubmittedCount,
        nextScheduledScanAt,
        summary: `Re-checked ${plural(removed.length, 'removed listing')}: ${relisted.length} reappeared, ${stillRemovedCount} still gone, ${unverifiedCount} could not be checked automatically`,
      };
    });
  }

  /** True when the profile is set up, automatic rescans are on, and the next one is due. */
  isRescanDue(): boolean {
    if (!this.getProfile().isConfigured) return false;
    const { autoRescanEnabled, nextScheduledScanAt } = this.getMonitoringSettings();
    return autoRescanEnabled && nextScheduledScanAt !== null && nextScheduledScanAt <= this.timestamp();
  }

  getMonitoringSettings(): MonitoringSettings {
    return monitoringFromRow(this.singleton('monitoring_settings'));
  }

  updateMonitoringSettings(input: MonitoringSettingsUpdate): MonitoringSettings {
    const update = defined(parse(monitoringUpdateSchema, input));
    return this.write(() => {
      const current = this.getMonitoringSettings();
      const next = { ...current, ...update };
      // Until the first full scan there is nothing to re-check, so nothing is scheduled.
      if (!next.autoRescanEnabled || !next.lastFullScanAt) {
        next.nextScheduledScanAt = null;
      } else if (!current.autoRescanEnabled || next.frequency !== current.frequency) {
        next.nextScheduledScanAt = this.nextScan(next.frequency);
      }
      upsert(this.db, 'monitoring_settings', monitoringToRow(next));
      return next;
    });
  }

  private nextScan(frequency: ScanFrequency): string {
    return addDays(this.now(), FREQUENCY_DAYS[frequency]).toISOString();
  }

  private recordScan({ full }: { full: boolean }): MonitoringSettings {
    const settings = this.getMonitoringSettings();
    if (full) settings.lastFullScanAt = this.timestamp();
    if (settings.autoRescanEnabled) settings.nextScheduledScanAt = this.nextScan(settings.frequency);
    upsert(this.db, 'monitoring_settings', monitoringToRow(settings));
    return settings;
  }

  /** Never submits to `sensitive` brokers: those need the user's consent each time. */
  private autoSubmit(brokers: DataBroker[]): number {
    if (!this.getMonitoringSettings().autoSubmitRemovals) return 0;
    const basic = brokers.filter((b) => b.removalTier === 'basic');
    for (const broker of basic) this.submitRemoval(broker);
    return basic.length;
  }

  // -------------------------------------------------------------- Email opt-outs

  /** The erasure notice as an email to the broker's privacy address, or to `overrideTo`. */
  getEmailOptOutPayload(brokerId: string, overrideTo?: string): EmailOptOutPayload {
    const profile = this.requireConfiguredProfile();
    return buildEmailOptOutPayload(this.broker(brokerId), profile, this.now(), overrideTo, aliasOf(this.optOutContact(profile)));
  }

  /** Refuses what the safety options speak against. */
  private requireSafeRecipient(broker: DataBroker, to: string, allowCrossDomain: boolean): void {
    this.requireConfirmedListing(broker);
    if (!this.getSafetySettings().strictDomainMatch || allowCrossDomain) return;
    const { emailMismatch, warning } = checkDomainTrust(broker.domain, { email: to });
    if (emailMismatch) {
      throw new ConflictError(
        `${warning} If you have verified that ${to} belongs to ${broker.name}, confirm that to continue. Strict Domain-Match Check is enabled in Settings.`,
      );
    }
  }

  /** The email to open as a draft in the user's mail app, once nothing speaks against it. */
  prepareMailtoOptOut(brokerId: string, overrideTo?: string, input: EmailDraftInput = {}): EmailOptOutPayload {
    const { allowCrossDomain } = parse(emailDraftSchema, input);
    const payload = this.getEmailOptOutPayload(brokerId, overrideTo);
    this.requireSafeRecipient(this.broker(brokerId), payload.to, allowCrossDomain);
    return payload;
  }

  /** The email to send through the user's mail server, once nothing speaks against sending it. */
  prepareSmtpOptOut(brokerId: string, overrideTo?: string, input: EmailSendInput = {}): EmailOptOutPayload {
    const { confirmSensitiveSharing, allowCrossDomain } = parse(emailSendSchema, input);
    if (this.getProfile().isDemo) {
      throw new ConflictError('Demo data is loaded. Set up your own profile before sending email to real companies.');
    }
    const payload = this.getEmailOptOutPayload(brokerId, overrideTo);
    const broker = this.broker(brokerId);
    this.requireSafeRecipient(broker, payload.to, allowCrossDomain);
    if (broker.removalTier === 'sensitive' && !confirmSensitiveSharing) throw this.needsConfirmation(broker);
    if (!this.getSmtpSettings().enabled) {
      throw new ConflictError('Sending from the app is off. Set up your mail server in Settings, or use your mail app.');
    }
    return payload;
  }

  /**
   * Records that an opt-out email went out, which puts the removal in progress. Without `submittedEmail`, the addresses
   * that the letter gives count as submitted: the alias in use, or else those of the profile.
   */
  markEmailOptOutSent(
    brokerId: string,
    toEmail: string,
    method: EmailOptOutMethod,
    messageId?: string,
    submittedEmail?: string,
  ): DataBroker {
    const sent = parse(emailOptOutSentSchema, { toEmail, method, messageId, submittedEmail });
    return this.write(() => {
      const profile = this.requireConfiguredProfile();
      const broker = this.broker(brokerId);
      const given = sent.submittedEmail ?? aliasOf(this.optOutContact(profile));
      const emails = given ? [given] : emailsInLetter(broker, profile);
      this.storeSubmissions(broker, emails, sent.method);
      this.setStatus(broker, 'in_progress');
      broker.requestSentAt = this.timestamp();
      this.saveBroker(
        broker,
        'email_sent',
        'Opt-out email sent',
        [
          `Sent to ${sent.toEmail} ${sent.method === 'smtp' ? 'through your mail server' : 'from your mail app'}.`,
          emails.length > 0 && `Submitted: ${emails.join(', ')}.`,
          sent.messageId && `Message ID: ${sent.messageId}`,
        ]
          .filter(Boolean)
          .join(' '),
      );
      return broker;
    });
  }

  private smtpRow(): Row | undefined {
    return this.db.prepare('SELECT * FROM smtp_settings WHERE id = ?').get(SINGLETON_ID);
  }

  getSmtpSettings(): SmtpSettings {
    const row = this.smtpRow();
    return row ? smtpSettingsFromRow(row) : DEFAULT_SMTP_SETTINGS;
  }

  /**
   * Saves the mail server settings. A plaintext password is refused: the caller encrypts it with the system
   * keychain and passes the result. Omit `encryptedPasswordB64` to keep the current one; an empty string removes it.
   */
  saveSmtpSettings(input: Omit<SmtpSettingsUpdate, 'password'>, encryptedPasswordB64?: string): SmtpSettings {
    const update = defined(parse(smtpSettingsSchema, input));
    return this.write(() => {
      const next = { ...this.getSmtpSettings(), ...update };
      if (next.enabled && !(next.host && next.fromEmail)) {
        throw new ValidationError('Enter the mail server and the address to send from before turning this on.');
      }
      const encrypted = encryptedPasswordB64 ?? this.getEncryptedSmtpPassword() ?? '';
      upsert(this.db, 'smtp_settings', smtpSettingsToRow(next, encrypted || null));
      return this.getSmtpSettings();
    });
  }

  /** For the main process only: it is not part of the renderer API or the MCP server. */
  getEncryptedSmtpPassword(): string | null {
    return (this.smtpRow()?.encrypted_password_b64 as string | null | undefined) ?? null;
  }

  // -------------------------------------------------------------- Aliases

  listAliases(filter: AliasFilter = {}): CloakedAlias[] {
    const { search, status, category } = parse(aliasFilterSchema, filter);
    return this.allAliases().filter(
      (a) =>
        (!status || a.status === status) &&
        (!category || a.category === category) &&
        matches(search, a.label, a.website, a.email, a.username),
    );
  }

  generateAliasCredentials(label?: string): AliasCredentials {
    if (label !== undefined && typeof label !== 'string') throw new ValidationError('Invalid input: label must be text');
    return generateCredentials(label);
  }

  createAlias(input: CreateAliasInput): CloakedAlias {
    const { notes, ...rest } = parse(createAliasSchema, input);
    return this.write(() => {
      const alias: CloakedAlias = {
        ...generateCredentials(rest.label),
        ...defined(rest),
        id: newId('als'),
        status: 'active',
        forwardedCount: 0,
        blockedCount: 0,
        notes: notes || undefined,
        createdAt: this.timestamp(),
      };
      if (this.allAliases().some((a) => a.email.toLowerCase() === alias.email.toLowerCase())) {
        throw new ConflictError(`An alias with the email ${alias.email} already exists`);
      }
      upsert(this.db, 'aliases', aliasToRow(alias));
      return alias;
    });
  }

  updateAlias(aliasId: string, input: UpdateAliasInput): CloakedAlias {
    const { regeneratePassword, notes, website, ...rest } = parse(updateAliasSchema, input);
    return this.write(() => {
      const alias: CloakedAlias = { ...this.find('aliases', aliasFromRow, aliasId, 'alias'), ...defined(rest) };
      if (website !== undefined) alias.website = website || undefined;
      if (notes !== undefined) alias.notes = notes || undefined;
      if (regeneratePassword) alias.password = generatePassword();
      upsert(this.db, 'aliases', aliasToRow(alias));
      return alias;
    });
  }

  deleteAlias(aliasId: string): { deletedId: string } {
    return this.remove('aliases', aliasId, 'alias');
  }

  // -------------------------------------------------------------- Dark web

  listBreaches(filter: BreachFilter = {}): DarkWebBreach[] {
    const { status, severity } = parse(breachFilterSchema, filter);
    return this.allBreaches().filter(
      (b) => (!status || b.status === status) && (!severity || b.severity === severity),
    );
  }

  updateBreach(breachId: string, input: BreachUpdate): DarkWebBreach {
    const { checklistItemId, completed = true, status } = parse(breachUpdateSchema, input);
    return this.write(() => {
      const breach = this.find('breaches', breachFromRow, breachId, 'breach');
      if (checklistItemId) {
        const item = breach.checklist.find((i) => i.id === checklistItemId);
        if (!item) throw new NotFoundError(`No checklist item with id "${checklistItemId}" in ${breach.sourceName}`);
        item.completed = completed;
        breach.status = checklistStatus(breach.checklist);
      } else if (status) {
        if (status !== 'in_remediation') {
          for (const item of breach.checklist) item.completed = status === 'resolved';
        }
        breach.status = status;
      }
      upsert(this.db, 'breaches', breachToRow(breach));
      return breach;
    });
  }

  /** Simulates a search of breach dumps for the profile's email addresses. */
  runDarkWebScan(): DarkWebScanResult {
    return this.write(() => {
      const scannedAt = this.timestamp();
      const { emails, phones } = this.requireConfiguredProfile();
      const known = new Set(this.allBreaches().map((b) => b.id));
      const candidates = emails.length ? DISCOVERABLE_BREACHES.filter((t) => !known.has(t.id)) : [];
      const newBreaches =
        candidates.length && this.chance(NEW_BREACH_CHANCE)
          ? [breachFromTemplate(this.pick(candidates), this.pick(emails), scannedAt)]
          : [];
      for (const breach of newBreaches) upsert(this.db, 'breaches', breachToRow(breach));

      const identifiersScanned = [...emails, ...phones];
      return {
        scannedAt,
        identifiersScanned,
        newBreaches,
        unresolvedCount: this.allBreaches().filter((b) => b.status !== 'resolved').length,
        summary: `Checked ${plural(identifiersScanned.length, 'identifier')}: ${plural(newBreaches.length, 'new breach', 'new breaches')}`,
      };
    });
  }

  // -------------------------------------------------------------- Call & Text Guard

  getCallGuardOverview(): CallGuardOverview {
    const actions = this.db
      .prepare('SELECT action, COUNT(*) AS n FROM spam_events GROUP BY action')
      .all();
    const total = (action: string) => Number(actions.find((row) => row.action === action)?.n ?? 0);
    return {
      settings: this.callGuardSettings(),
      rules: this.numberRules(),
      recentEvents: this.spamEvents(50),
      stats: {
        blockedTotal: total('blocked'),
        blockedLast7Days: this.count(
          "SELECT COUNT(*) AS n FROM spam_events WHERE action = 'blocked' AND created_at >= ?",
          addDays(this.now(), -7).toISOString(),
        ),
        screenedTotal: total('screened'),
        allowedTotal: total('allowed'),
        byCategory: this.db
          .prepare('SELECT category, COUNT(*) AS n FROM spam_events GROUP BY category ORDER BY n DESC, category')
          .all()
          .map((row) => ({ category: row.category as SpamCategory, count: Number(row.n) })),
      },
    };
  }

  updateCallGuardSettings(input: CallGuardSettingsUpdate): CallGuardSettings {
    const update = defined(parse(callGuardUpdateSchema, input));
    return this.write(() => {
      const settings = { ...this.callGuardSettings(), ...update };
      upsert(this.db, 'call_guard_settings', callGuardSettingsToRow(settings));
      return settings;
    });
  }

  addNumberRule(input: NumberRuleInput): NumberRule {
    const { pattern, type, label } = parse(numberRuleSchema, input);
    return this.write(() => {
      const existing = this.numberRules().find((r) => normalizeNumber(r.pattern) === normalizeNumber(pattern));
      if (existing) {
        throw new ConflictError(`A rule for ${existing.pattern} already exists: ${existing.type} (${existing.id})`);
      }
      const rule: NumberRule = {
        id: newId('rul'),
        pattern,
        type,
        label: label ?? pattern,
        hitCount: 0,
        createdAt: this.timestamp(),
      };
      upsert(this.db, 'number_rules', numberRuleToRow(rule));
      return rule;
    });
  }

  removeNumberRule(ruleId: string): { deletedId: string } {
    return this.remove('number_rules', ruleId, 'number rule');
  }

  /** Simulates an incoming call or text and records what the guard does with it. */
  simulateSpamEvent(input: SimulateSpamInput = {}): SpamEvent {
    const { kind, category, fromNumber, content } = parse(simulateSpamSchema, input);
    return this.write(() => {
      const exact = SPAM_TEMPLATES.filter(
        (t) => (!kind || t.kind === kind) && (category ? t.category === category : t.category !== 'legitimate'),
      );
      // Not every category has a template for both calls and texts.
      const template = this.pick(exact.length ? exact : SPAM_TEMPLATES.filter((t) => t.category === category));
      const contact = {
        kind: kind ?? template.kind,
        category: template.category,
        fromNumber: fromNumber ?? template.fromNumber,
        callerLabel: fromNumber ? 'Unknown Caller' : template.callerLabel,
        content: content ?? template.content,
        riskScore: RISK_SCORES[template.category],
      };
      const { action, reason, rule } = evaluateContact(contact, this.callGuardSettings(), this.numberRules());
      if (rule) this.db.prepare('UPDATE number_rules SET hit_count = hit_count + 1 WHERE id = ?').run(rule.id);

      const event: SpamEvent = { ...contact, id: newId('spm'), action, reason, createdAt: this.timestamp() };
      upsert(this.db, 'spam_events', spamEventToRow(event));
      return event;
    });
  }

  // -------------------------------------------------------------- Reports

  exportReport(format: ReportFormat): ReportExport {
    const parsedFormat = parse(reportFormatSchema, format);
    const generatedAt = this.timestamp();
    const report: PrivacyReport = {
      generatedAt,
      disclosure: REPORT_DISCLOSURE,
      profile: redactProfile(this.getProfile()),
      overview: this.getOverview(),
      // The registry's instructions are long, and not about the user.
      brokers: this.listBrokers().map(({ instructionsMd: _instructionsMd, ...broker }) => broker),
      breaches: this.allBreaches(),
      aliases: this.allAliases().map(({ password: _password, ...alias }) => alias),
      callGuard: this.getCallGuardOverview().stats,
    };
    return {
      format: parsedFormat,
      filename: `cloaked-privacy-report-${generatedAt.slice(0, 10)}.${parsedFormat}`,
      mimeType: parsedFormat === 'html' ? 'text/html' : 'application/json',
      content: parsedFormat === 'html' ? renderReportHtml(report) : JSON.stringify(report, null, 2),
      generatedAt,
    };
  }

  // -------------------------------------------------------------- Alerts

  alertCursor(): AlertCursor {
    return {
      brokerEvents: this.count('SELECT COALESCE(MAX(rowid), 0) AS n FROM broker_events'),
      spamEvents: this.count('SELECT COALESCE(MAX(rowid), 0) AS n FROM spam_events'),
    };
  }

  /** New exposures, relistings and blocked spam recorded by any process after `since`. */
  alertsSince(since: AlertCursor): Alerts {
    const cursor = this.alertCursor();
    const events = this.brokerEvents(
      'WHERE e.rowid > ? AND e.rowid <= ? ORDER BY e.rowid',
      since.brokerEvents,
      cursor.brokerEvents,
    );
    return {
      exposures: events.filter((e) => e.eventType === 'exposure_detected'),
      relistings: events.filter((e) => e.eventType === 'relisted'),
      blockedSpam: this.db
        .prepare("SELECT * FROM spam_events WHERE action = 'blocked' AND rowid > ? AND rowid <= ? ORDER BY rowid")
        .all(since.spamEvents, cursor.spamEvents)
        .map(spamEventFromRow),
      cursor,
    };
  }

  // -------------------------------------------------------------- Broker transitions

  private notRemovableReason(broker: DataBroker): string {
    return NOT_REMOVABLE[broker.status as keyof typeof NOT_REMOVABLE];
  }

  private submitRemoval(broker: DataBroker): DataBroker {
    this.setStatus(broker, 'queued');
    this.saveBroker(broker, 'removal_requested', 'Removal requested', `Opt-out request queued for ${broker.domain}`);
    return broker;
  }

  private confirmRemoval(broker: DataBroker): void {
    this.setStatus(broker, 'removed');
    this.saveBroker(broker, 'removal_confirmed', 'Removal confirmed', `Your listing on ${broker.domain} is gone`);
  }

  private expose(broker: DataBroker): void {
    this.setStatus(broker, 'exposed');
    this.saveBroker(
      broker,
      'exposure_detected',
      'Exposure found',
      broker.lastCheckNote ?? `${broker.name} lists your data`,
    );
  }

  private relist(broker: DataBroker): void {
    this.setStatus(broker, 'relisted');
    this.saveBroker(broker, 'relisted', 'Listing reappeared', `${broker.name} published your data again after removing it`);
  }

  /** Applies a status in memory and keeps the fields that depend on it consistent. */
  private setStatus(broker: DataBroker, status: BrokerStatus): void {
    const now = this.timestamp();
    broker.status = status;
    broker.actionRequiredReason = undefined;
    broker.actionRequiredSteps = undefined;
    broker.estimatedCompletionAt = undefined;
    broker.removedAt = undefined;

    switch (status) {
      case 'queued':
        broker.requestSentAt = now;
        break;
      case 'in_progress':
        broker.requestSentAt ??= now;
        break;
      case 'action_required':
        broker.requestSentAt ??= now;
        broker.actionRequiredReason = `${broker.name} needs you to confirm your identity before it removes the listing.`;
        broker.actionRequiredSteps = [
          `Check your inbox for a confirmation message from ${broker.domain}`,
          'Follow the link in the message and confirm the opt-out request',
          'Share only the minimum information needed to match your listing',
          'Return here and mark the verification as complete',
        ];
        break;
      case 'removed':
        broker.removedAt = now;
        break;
      case 'relisted':
        broker.requestSentAt = undefined;
        broker.reappearanceCount += 1;
        break;
      case 'unscanned':
        broker.lastScannedAt = '';
        broker.requestSentAt = undefined;
        broker.lastCheckOutcome = undefined;
        broker.lastCheckNote = undefined;
        broker.checkedUrl = undefined;
        break;
      case 'exposed':
      case 'manual_check':
      case 'skipped':
      case 'clear':
        broker.requestSentAt = undefined;
        break;
      case 'defunct':
        broker.requestSentAt = undefined;
        // Nobody has to review the opt-out page of a site that is gone.
        broker.pageChangeSummary = undefined;
        break;
    }

    if (status === 'queued' || status === 'in_progress') {
      broker.estimatedCompletionAt = addDays(this.now(), broker.avgRemovalDays).toISOString();
    }
    if (status === 'clear' || status === 'unscanned' || status === 'manual_check' || status === 'defunct') {
      broker.exposedFields = [];
      broker.exposedDataPreview = {};
    }
  }

  /** Saves a broker without recording an event. */
  private storeBroker(broker: DataBroker): void {
    broker.asksMoreThanExposed = asksMoreThanExposed(broker.requiredInfoToRemove, broker.exposedFields);
    broker.nextRecheckDueAt = nextRecheckDueAt(broker);
    upsert(this.db, 'brokers', brokerToRow(broker));
  }

  private saveBroker(broker: DataBroker, eventType: BrokerEventType, title: string, description: string): void {
    this.storeBroker(broker);
    upsert(
      this.db,
      'broker_events',
      brokerEventToRow({
        id: newId('evt'),
        brokerId: broker.id,
        eventType,
        title,
        description,
        createdAt: this.timestamp(),
      }),
    );
  }

  // -------------------------------------------------------------- Data access

  private write<T>(fn: () => T): T {
    return transaction(this.db, fn);
  }

  private timestamp(): string {
    return this.now().toISOString();
  }

  private chance(probability: number): boolean {
    return this.random() < probability;
  }

  private pick<T>(items: T[]): T {
    return items[Math.floor(this.random() * items.length)]!;
  }

  private count(sql: string, ...params: SQLInputValue[]): number {
    return Number(this.db.prepare(sql).get(...params)!.n);
  }

  private singleton(table: 'profile' | 'call_guard_settings' | 'monitoring_settings'): Row {
    return this.db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(SINGLETON_ID)!;
  }

  private find<T>(table: TableName, fromRow: (row: Row) => T, id: string, noun: string): T {
    const row = this.db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(parse(idSchema, id));
    if (!row) throw new NotFoundError(`No ${noun} with id "${id}"`);
    return fromRow(row);
  }

  private remove(table: TableName, id: string, noun: string): { deletedId: string } {
    const deletedId = parse(idSchema, id);
    const { changes } = this.db.prepare(`DELETE FROM ${table} WHERE id = ?`).run(deletedId);
    if (!changes) throw new NotFoundError(`No ${noun} with id "${deletedId}"`);
    return { deletedId };
  }

  private broker(id: string): DataBroker {
    return this.find('brokers', (row) => brokerFromRow(row, this.submissionsOf(String(row.id))), id, 'broker');
  }

  private allBrokers(): DataBroker[] {
    const submissions = new Map<unknown, EmailSubmission[]>();
    for (const row of this.db.prepare('SELECT * FROM broker_email_submissions ORDER BY submitted_at DESC, rowid DESC').all()) {
      const ofBroker = submissions.get(row.broker_id);
      if (ofBroker) ofBroker.push(emailSubmissionFromRow(row));
      else submissions.set(row.broker_id, [emailSubmissionFromRow(row)]);
    }
    return this.db
      .prepare('SELECT * FROM brokers ORDER BY name')
      .all()
      .map((row) => brokerFromRow(row, submissions.get(row.id)));
  }

  private submissionsOf(brokerId: string): EmailSubmission[] {
    return this.db
      .prepare('SELECT * FROM broker_email_submissions WHERE broker_id = ? ORDER BY submitted_at DESC, rowid DESC')
      .all(brokerId)
      .map(emailSubmissionFromRow);
  }

  private brokerEvents(clause: string, ...params: SQLInputValue[]): BrokerEvent[] {
    return this.db
      .prepare(`SELECT e.*, b.name AS broker_name FROM broker_events e JOIN brokers b ON b.id = e.broker_id ${clause}`)
      .all(...params)
      .map(brokerEventFromRow);
  }

  private allAliases(): CloakedAlias[] {
    return this.db.prepare('SELECT * FROM aliases ORDER BY created_at DESC').all().map(aliasFromRow);
  }

  private allBreaches(): DarkWebBreach[] {
    return this.db.prepare('SELECT * FROM breaches ORDER BY discovered_at DESC').all().map(breachFromRow);
  }

  private callGuardSettings(): CallGuardSettings {
    return callGuardSettingsFromRow(this.singleton('call_guard_settings'));
  }

  private numberRules(): NumberRule[] {
    return this.db.prepare('SELECT * FROM number_rules ORDER BY created_at DESC').all().map(numberRuleFromRow);
  }

  private spamEvents(limit: number): SpamEvent[] {
    return this.db
      .prepare('SELECT * FROM spam_events ORDER BY created_at DESC, rowid DESC LIMIT ?')
      .all(limit)
      .map(spamEventFromRow);
  }
}
