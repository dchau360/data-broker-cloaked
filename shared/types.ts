/** Domain types shared by the core engine, Electron main, the renderer and the MCP server. */
import type { GuidedBrowserInput } from './guided';

// ---------------------------------------------------------------- Profile

export interface ProtectedProfile {
  id: string;
  /** True once the profile has at least one name, email, phone or address. Scans and removals need this. */
  isConfigured: boolean;
  /** True while the profile is the fictional sample; saving any edit makes it false. */
  isDemo: boolean;
  /** Empty when not provided: any single identifier is enough to set up a profile. */
  fullName: string;
  formerNames: string[];
  /** ISO date, YYYY-MM-DD, or an empty string when not provided. */
  dob: string;
  /** One-line postal addresses; the first entry is the current address. */
  addresses: string[];
  phones: string[];
  emails: string[];
  relatives: string[];
  employers: string[];
  /** Exactly 4 digits. Never written to letters, and redacted in reports. */
  ssnLast4?: string;
  /** Two-letter US state code. */
  driversLicenseState?: string;
  /** Last 4 letters or digits. Never written to letters, and redacted in reports. */
  driversLicenseLast4?: string;
  updatedAt: string;
}

/** US states, the District of Columbia and territories, as used on driver's licenses. */
export const US_STATE_CODES = [
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME',
  'MD', 'MA', 'MI', 'MN', 'MS', 'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA',
  'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV', 'WI', 'WY', 'DC', 'AS', 'GU', 'MP', 'PR', 'VI',
] as const;

/**
 * An empty string clears `fullName`, `dob`, `ssnLast4`, `driversLicenseState` or `driversLicenseLast4`.
 * `isConfigured` and `isDemo` follow from what is saved and cannot be set.
 */
export type ProfileUpdate = Partial<Omit<ProtectedProfile, 'id' | 'updatedAt' | 'isConfigured' | 'isDemo'>>;

// ---------------------------------------------------------------- Brokers

export const BROKER_CATEGORIES = [
  'people_search',
  'background_check',
  'marketing_adtech',
  'financial_credit',
  'public_records',
  'b2b_leadgen',
] as const;
export type BrokerCategory = (typeof BROKER_CATEGORIES)[number];

export const BROKER_STATUSES = [
  'unscanned',
  'exposed',
  /** No automatic check could settle it, so the user has to look at the site. */
  'manual_check',
  'queued',
  'in_progress',
  'action_required',
  'removed',
  'relisted',
  'skipped',
  'clear',
  /** The site is gone, parked or for sale, so there is nobody to ask and nothing left to check. */
  'defunct',
] as const;
export type BrokerStatus = (typeof BROKER_STATUSES)[number];

/**
 * `basic` brokers remove a listing for details that are already public plus an email address;
 * `sensitive` ones ask for private information first.
 */
export const REMOVAL_TIERS = ['basic', 'sensitive'] as const;
export type RemovalTier = (typeof REMOVAL_TIERS)[number];

export const RISK_LEVELS = ['high', 'medium', 'low'] as const;
export type RiskLevel = (typeof RISK_LEVELS)[number];

export const OPT_OUT_METHODS = [
  'automated_form',
  'ccpa_email',
  'suppression_api',
  'manual_verification',
] as const;
export type OptOutMethod = (typeof OPT_OUT_METHODS)[number];

/** How much harm a listing can do and how likely it is to matter, as judged by the registry's editors. */
export const BROKER_PRIORITIES = ['crucial', 'high', 'standard'] as const;
export type BrokerPriority = (typeof BROKER_PRIORITIES)[number];

/** How much of an opt-out can be automated: an email, a form to fill in with help, or steps only a person can do. */
export const AUTOMATION_TIERS = ['auto', 'assisted', 'guided'] as const;
export type AutomationTier = (typeof AUTOMATION_TIERS)[number];

export const LINK_STATUSES = [
  'unknown',
  'ok',
  /** The link leads to another address. `linkRedirectWarning` is set when that is somebody else's site. */
  'redirect',
  'broken',
  /** The site is up but only lets people in. Bot checks are never bypassed. */
  'bot_blocked',
  'unreachable',
] as const;
/** What the last check of a broker's opt-out link found. */
export type LinkStatus = (typeof LINK_STATUSES)[number];

/** How the last look at a broker's site ended. Everything but `user_verified` comes from an automatic check. */
export type LiveCheckOutcome =
  | 'exposed'
  | 'clear'
  /** The site answered with a CAPTCHA or another bot check, which is never bypassed. */
  | 'blocked_bot_check'
  /** There is no public search, or none that can be opened with the details in the profile. */
  | 'no_public_search'
  | 'unreachable'
  /** The user looked at the site and recorded what they saw. */
  | 'user_verified';

export const EMAIL_SUBMISSION_METHODS = ['guided_form', 'mailto', 'smtp', 'manual'] as const;
/** `manual`: the user marked it by hand. */
export type EmailSubmissionMethod = (typeof EMAIL_SUBMISSION_METHODS)[number];

/** One of the user's email addresses that was submitted to a broker for removal. */
export interface EmailSubmission {
  /** Trimmed and in lower case. */
  email: string;
  /** The last time, if it was submitted more than once. */
  submittedAt: string;
  method?: EmailSubmissionMethod;
}

export interface EmailSubmissionInput {
  email: string;
  /** Defaults to `guided_form`. */
  method?: EmailSubmissionMethod;
}

export interface DataBroker {
  id: string;
  name: string;
  domain: string;
  category: BrokerCategory;
  riskLevel: RiskLevel;
  status: BrokerStatus;
  optOutMethod: OptOutMethod;
  avgRemovalDays: number;
  removalTier: RemovalTier;
  /** What the broker asks you to submit or verify before it removes a listing. */
  requiredInfoToRemove: string[];
  /** How far the broker can be trusted with that information, and how to share less of it. */
  sharingRiskNote: string;
  /** True when the broker asks for sensitive proof that its listing does not already show. */
  asksMoreThanExposed: boolean;
  exposedFields: string[];
  /**
   * Field label -> what the listing shows. Partially masked when it comes from a scan, and exact when the user ticked
   * it, with several values joined by ` · `.
   */
  exposedDataPreview: Record<string, string>;
  actionRequiredReason?: string;
  actionRequiredSteps?: string[];
  /** Empty while the broker has never been scanned. */
  lastScannedAt: string;
  requestSentAt?: string;
  removedAt?: string;
  estimatedCompletionAt?: string;
  reappearanceCount: number;
  isCustom: boolean;
  notes?: string;
  /** Address for privacy and opt-out requests, when known. */
  privacyEmail?: string;
  /** False for companies that sell data without a page where people can look themselves up. */
  hasPublicSearch: boolean;
  /** Unset until the first live check. */
  lastCheckOutcome?: LiveCheckOutcome;
  /** Why the last check ended as it did, in words for the user. */
  lastCheckNote?: string;
  /** The address opened by the last check. Can contain the identifier that was searched for. */
  checkedUrl?: string;
  /** Opt-out page from the broker registry. Always `https:`. */
  optOutUrl?: string;
  /** How to opt out, step by step, as simple Markdown from the broker registry. Third-party text. */
  instructionsMd?: string;
  requiresCaptcha?: boolean;
  requiresId?: boolean;
  requiresPhone?: boolean;
  chargesFee?: boolean;
  /** The day the registry last confirmed its entry on the live site, YYYY-MM-DD. Unset for most entries. */
  lastVerifiedAt?: string;
  /** GitHub repository that the registry details come from. */
  registrySource?: string;
  priority: BrokerPriority;
  automationTier: AutomationTier;
  /** Days after a removal when the broker may have listed the user again. */
  readdDays: number;
  /** Set only for removed listings: `removedAt` plus `readdDays`. */
  nextRecheckDueAt?: string;
  /** The kind of company that California's Delete Act covers. See `CA_DROP_URL` (shared/registry.ts). */
  caDropEligible: boolean;
  /** From the last check in this app, or else from the registry. */
  linkStatus: LinkStatus;
  /** This and the next three are set only by a check in this app. */
  linkHttpStatus?: number;
  /** Where the link led after redirects. Third-party text, and not always `https:`. */
  linkFinalUrl?: string;
  linkCheckedAt?: string;
  /**
   * Set when the link led to a domain that is neither the broker's own nor an audited portal. Together with the
   * status `broken`, the domain appears to be parked or for sale.
   */
  linkRedirectWarning?: string;
  /** When the opt-out page was last seen to differ from the time before. */
  pageChangedAt?: string;
  /** What changed on the opt-out page. Unset once the user has acknowledged it. */
  pageChangeSummary?: string;
  /** The email addresses submitted to the broker so far, the latest first. */
  submittedEmails: EmailSubmission[];
}

export type BrokerEventType =
  | 'exposure_detected'
  | 'custom_added'
  | 'removal_requested'
  | 'broker_acknowledged'
  | 'action_required'
  | 'verification_completed'
  | 'removal_confirmed'
  | 'relisted'
  | 'skipped_sharing'
  | 'rescan_completed'
  | 'manual_check_required'
  | 'email_sent'
  | 'status_changed'
  | 'note_updated'
  | 'page_changed';

export interface BrokerEvent {
  id: string;
  brokerId: string;
  brokerName: string;
  eventType: BrokerEventType;
  title: string;
  description: string;
  createdAt: string;
}

/** Pages on the broker's own site. Always `https:`. */
export interface BrokerLinks {
  /** Where to look for a listing. Contains the identifier only if the site has a known address for such a search. */
  lookupUrl: string;
  /** Where to ask for removal, or the home page when no opt-out page is known. */
  optOutUrl: string;
}

/** How the domains of an opt-out link and address compare with the broker's own domain and the audited portals. */
export interface DomainTrustResult {
  /** True when nothing that was checked leads to a foreign domain. */
  trusted: boolean;
  urlMismatch: boolean;
  emailMismatch: boolean;
  urlHost?: string;
  emailDomain?: string;
  /** Root domain of the audited portal that takes this broker's requests, if they do not go to its own domain. */
  matchedPortal?: string;
  /** Set when something does not match. */
  warning?: string;
}

/** The address that an opt-out letter gives for replies. */
export interface OptOutContact {
  /** Unset when the profile has no email address and no alias is used. */
  optOutReplyEmail?: string;
  /** True when that address is a Cloaked alias. */
  usingAliasEmail: boolean;
}

/** `optOutUrl` is the broker's home page while `openHomepageFirst` is on. */
export interface BrokerDetailResponse extends BrokerLinks, OptOutContact {
  broker: DataBroker;
  /** The opt-out page on record, whatever `optOutUrl` opens. Unset when only the home page is known. */
  registryOptOutUrl?: string;
  /** About `registryOptOutUrl` and the broker's privacy address. */
  domainTrust: DomainTrustResult;
  /** Newest first. */
  events: BrokerEvent[];
  /** Plain-text erasure notice populated from the protected profile. */
  optOutLetter: string;
}

export interface BrokerFilter {
  search?: string;
  status?: BrokerStatus | BrokerStatus[];
  category?: BrokerCategory;
  riskLevel?: RiskLevel;
  removalTier?: RemovalTier;
  priority?: BrokerPriority;
  linkStatus?: LinkStatus;
  caDropEligible?: boolean;
  /** Only brokers whose opt-out page changed, and where nobody has acknowledged that yet. */
  pageChangedOnly?: boolean;
}

export interface CustomBrokerInput {
  name: string;
  /** Bare domain or full URL of the listing. */
  domain: string;
  category: BrokerCategory;
  riskLevel?: RiskLevel;
  optOutMethod?: OptOutMethod;
  exposedFields?: string[];
  /** Defaults to `sensitive` when `requiredInfoToRemove` lists sensitive proof, otherwise `basic`. */
  removalTier?: RemovalTier;
  requiredInfoToRemove?: string[];
  sharingRiskNote?: string;
  notes?: string;
}

export interface BrokerUpdate {
  status?: BrokerStatus;
  /** An empty string clears the note. */
  notes?: string;
}

export interface RequestRemovalInput {
  /**
   * Required for `sensitive` brokers: the user has seen what the broker asks for and agrees to share it.
   * With it, a request that is waiting for the user's verification can be submitted again.
   */
  confirmSensitiveSharing?: boolean;
}

export interface EmailDraftInput {
  /** The user has verified that an address on a foreign domain belongs to the broker. See `strictDomainMatch`. */
  allowCrossDomain?: boolean;
}

export interface EmailSendInput extends RequestRemovalInput, EmailDraftInput {}

export interface SkipBrokerInput {
  reason?: string;
}

export interface BulkRemovalInput {
  /** Restrict to these brokers. Omit to include every exposed or relisted broker. */
  brokerIds?: string[];
  category?: BrokerCategory;
  riskLevel?: RiskLevel;
  /** Also request removal from `sensitive` brokers (default false). */
  includeSensitive?: boolean;
}

export interface BulkRemovalResult {
  submittedCount: number;
  submitted: DataBroker[];
  /** Matching brokers left alone because they ask for private information. */
  skippedSensitive: DataBroker[];
  /** Requested ids that were not in a removable state. */
  skipped: { brokerId: string; reason: string }[];
}

export interface VerificationInput {
  confirmationCode?: string;
  note?: string;
}

export interface BrokerRescanResult {
  broker: DataBroker;
  previousStatus: BrokerStatus;
  statusChanged: boolean;
  message: string;
}

export const MANUAL_CHECK_VERDICTS = ['exposed', 'clear', 'in_progress', 'removed', 'skipped', 'defunct'] as const;
/** What the user saw or did on the broker's site. */
export type ManualCheckVerdict = (typeof MANUAL_CHECK_VERDICTS)[number];

export interface ManualCheckInput {
  verdict: ManualCheckVerdict;
  note?: string;
  /** Kinds of data seen on the listing, such as "Phone Number". */
  matchedFields?: string[];
  /** Field label -> exactly what was seen, such as the one email address of several that is listed. */
  matchedPreview?: Record<string, string>;
  /**
   * With the verdict `exposed`, only updates the details of a listing that is on record, so that a removal request
   * already under way stays as it is.
   */
  keepStatus?: boolean;
  /** With the verdict `in_progress`, the email address that the user submitted. Recorded as a submission. */
  email?: string;
}

export interface SimulateResponsesInput {
  /** Maximum number of pending requests to advance (default 5). */
  count?: number;
}

export interface SimulateResponsesResult {
  processedCount: number;
  acknowledged: DataBroker[];
  removed: DataBroker[];
  actionRequired: DataBroker[];
  summary: string;
}

// ---------------------------------------------------------------- Broker registry

export const REGISTRY_SOURCES = ['github', 'bundled'] as const;
/** The current registry on GitHub, or the copy that ships with the app. */
export type RegistrySource = (typeof REGISTRY_SOURCES)[number];

export interface RegistrySyncInput {
  /** Defaults to `github`, which falls back to the bundled copy when GitHub cannot be reached. */
  source?: RegistrySource;
  /** From a preview. The sync is refused if the registry is no longer the one that was previewed. */
  expectedFingerprint?: string;
}

export interface RegistryPreviewInput {
  /** Defaults to `github`, which falls back to the bundled copy when GitHub cannot be reached. */
  source?: RegistrySource;
}

/** Which edition of the registry was read, and whether it is what its publisher released. */
export interface RegistryDataset {
  /** Null when unknown, such as before the first sync. */
  datasetVersion: string | null;
  /** `sha256:` and 64 hex digits. */
  contentHash: string | null;
  /** True when the hash in the manifest, the hash in the data and the hash of the data itself are all the same. */
  hashVerified: boolean;
  /** Brokers with a researched entry. */
  authoredCount: number;
  /** Brokers that the registry knows of but has no entry for yet. */
  backlogCount: number;
  /** Entries that have never been confirmed on the live site. */
  unverifiedCount: number;
}

export interface RegistryUrlChange {
  domain: string;
  name: string;
  oldUrl: string | null;
  newUrl: string | null;
  crossDomainWarning?: string;
}

export interface RegistryEmailChange {
  domain: string;
  name: string;
  oldEmail: string | null;
  newEmail: string | null;
  crossDomainWarning?: string;
}

export interface RegistryCrossDomainFlag {
  domain: string;
  name: string;
  /** Set when the opt-out link is what leads elsewhere. */
  optOutUrl?: string;
  /** Set when the privacy address is what leads elsewhere. */
  privacyEmail?: string;
  warning: string;
  /** False when it would replace a link or address of a broker that is already tracked. */
  isNew: boolean;
}

/** What a registry sync would do. Nothing has been saved. */
export interface RegistrySyncPreview extends RegistryDataset {
  sourceRepo: string;
  usedFallback: boolean;
  /** Identifies the registry that was read. Pass it to the sync as `expectedFingerprint`. */
  fingerprint: string;
  totalInRegistry: number;
  addedCount: number;
  /** Tracked brokers with at least one detail that would change. */
  updatedCount: number;
  /** Tracked brokers that the registry says nothing new about. */
  unchangedCount: number;
  urlChanges: RegistryUrlChange[];
  emailChanges: RegistryEmailChange[];
  /** New or changed links and addresses on a foreign domain. Those of tracked brokers come first. */
  crossDomainFlags: RegistryCrossDomainFlag[];
  /** The first new brokers, for display. */
  sampleAdded: Pick<DataBroker, 'domain' | 'name' | 'category' | 'removalTier'>[];
}

/** The dataset fields are about the last sync. */
export interface RegistrySyncStatus extends RegistryDataset {
  /** GitHub repository, as `owner/name`. */
  sourceRepo: string;
  /** Where the last imported data came from, or where the next sync will look. */
  sourceUrl: string;
  license: string;
  /** Null until the first sync. */
  lastSyncedAt: string | null;
  /** What the last sync imported. Null until the first sync. */
  source: RegistrySource | null;
  /** Every tracked broker right now, whatever its origin. */
  totalBrokers: number;
  /** Tracked brokers with details from the registry. */
  registryBrokers: number;
  lastAdded: number;
  lastUpdated: number;
  /** True when the last sync asked for GitHub but had to use the bundled copy. */
  usedFallback: boolean;
}

export interface RegistrySyncResult extends RegistryDataset {
  /** Brokers that were not tracked before. They start as unscanned. */
  addedCount: number;
  /** Brokers that were already tracked, and had their registry details refreshed. */
  updatedCount: number;
  /** Registry entries that could not be read, and were left out. */
  skippedCount: number;
  /** Every tracked broker after the sync. */
  totalBrokers: number;
  source: RegistrySource;
  usedFallback: boolean;
  sourceRepo: string;
  syncedAt: string;
  summary: string;
}

// ---------------------------------------------------------------- Opt-out links & pages

/** Which opt-out pages to look at. */
export interface OptOutCheckInput {
  /** Omit to take every broker with a known opt-out page, those not looked at for the longest time first. */
  brokerIds?: string[];
  /** Defaults to 100 without `brokerIds`, and to all of them with it. */
  limit?: number;
}

export interface LinkCheckResult {
  brokerId: string;
  brokerName: string;
  /** The address that was checked. */
  url: string;
  linkStatus: Exclude<LinkStatus, 'unknown'>;
  linkHttpStatus?: number;
  linkFinalUrl?: string;
  linkRedirectWarning?: string;
  /** Set only when the broker's domain is parked, for sale or gone. Never for a block, an error or a timeout. */
  defunctReason?: string;
}

export interface LinkCheckBatchResult {
  checkedAt: string;
  checkedCount: number;
  okCount: number;
  redirectCount: number;
  brokenCount: number;
  botBlockedCount: number;
  unreachableCount: number;
  /** Links that now lead to somebody else's site. Included in `redirectCount`. */
  untrustedRedirectCount: number;
  /** Brokers marked defunct by this check. Their links are included in `brokenCount` or `unreachableCount`. */
  autoDefunctCount: number;
  /** Brokers with a known opt-out page that `limit` left out. */
  remainingCount: number;
  results: LinkCheckResult[];
  summary: string;
}

/** What an opt-out page looked like at one moment. */
export interface OptOutSnapshot {
  finalUrl: string;
  /** Unset when the site did not answer. */
  httpStatus?: number;
  /** SHA-256 of the visible text. */
  textHash: string;
  /** Sorted, such as `email:email` or `state:select`. */
  formFields: string[];
  hasCaptcha: boolean;
  /** True when a bot check or a refusal was shown instead of the page. */
  botBlocked: boolean;
}

export type PageChangeKind = 'redirect_changed' | 'form_fields_changed' | 'captcha_changed' | 'page_text_changed';

export interface PageMonitorResult {
  brokerId: string;
  brokerName: string;
  url: string;
  /** `bot_blocked` and `unavailable` pages could not be compared, which says nothing about changes. */
  outcome: 'baseline' | 'unchanged' | 'changed' | 'bot_blocked' | 'unavailable';
  changed: boolean;
  /** True when this was the first look, so that there was nothing to compare with. */
  isBaseline: boolean;
  changeKinds: PageChangeKind[];
  /** In words for the user. Can quote the page, which is third-party text. */
  changes: string[];
  snapshot: OptOutSnapshot;
}

export interface PageMonitorBatchResult {
  checkedAt: string;
  checkedCount: number;
  changedCount: number;
  baselineCount: number;
  unchangedCount: number;
  botBlockedCount: number;
  unavailableCount: number;
  /** Brokers with a known opt-out page that `limit` left out. */
  remainingCount: number;
  results: PageMonitorResult[];
  summary: string;
}

/** Removed listings by when they are due for another look. Each list has the most urgent first. */
export interface RecheckScheduleResponse {
  generatedAt: string;
  overdue: DataBroker[];
  /** Within the next 14 days. */
  dueSoon: DataBroker[];
  upcoming: DataBroker[];
}

// ---------------------------------------------------------------- Quick lookup

export const LOOKUP_KINDS = ['phone', 'email', 'name', 'address'] as const;
export type LookupKind = (typeof LOOKUP_KINDS)[number];

export interface QuickLookupInput {
  kind: LookupKind;
  value: string;
  /** Add the value to the profile (default false). Refused in demo mode. */
  saveToProfile?: boolean;
}

/** Brokers that index one kind of identifier. No site was contacted, so their statuses come from earlier checks. */
export interface QuickLookupResult {
  kind: LookupKind;
  value: string;
  savedToProfile: boolean;
  totalMatched: number;
  /** Those needing attention first. Their status always refers to the saved profile. */
  basicBrokers: DataBroker[];
  sensitiveBrokers: DataBroker[];
  /** By broker id. */
  links: Record<string, BrokerLinks>;
  summary: string;
}

// ---------------------------------------------------------------- Scans & monitoring

export interface ScanResult {
  startedAt: string;
  completedAt: string;
  /** Brokers looked at. Those with a request in progress, removed or skipped are left out. */
  brokersScanned: number;
  /** Brokers whose live page matched the profile, and that were not listed as exposed before. */
  newExposures: DataBroker[];
  /** Searches that loaded and showed no match. */
  verifiedClearCount: number;
  blockedByBotCheckCount: number;
  /** Not contacted: they have no public search, or none for the details in the profile. */
  noPublicSearchCount: number;
  unreachableCount: number;
  /** Brokers marked defunct because their domain is parked, for sale or gone. Included in `unreachableCount`. */
  autoDefunctCount: number;
  /** Listings currently exposed or relisted after the scan. */
  openExposureCount: number;
  autoSubmittedCount: number;
  nextScheduledScanAt: string | null;
  summary: string;
}

/** Sent for each broker as a scan gets to it. */
export interface ScanProgressEvent {
  completed: number;
  total: number;
  brokerName: string;
  outcome: LiveCheckOutcome;
}

export interface RescanResult {
  startedAt: string;
  completedAt: string;
  /** Previously removed listings that were re-checked. */
  brokersChecked: number;
  /** Searches that loaded and showed no match. */
  stillRemovedCount: number;
  /** Listings that could not be checked automatically. They keep their status. */
  unverifiedCount: number;
  relisted: DataBroker[];
  autoSubmittedCount: number;
  nextScheduledScanAt: string | null;
  summary: string;
}

export const SCAN_FREQUENCIES = ['weekly', 'biweekly', 'monthly'] as const;
export type ScanFrequency = (typeof SCAN_FREQUENCIES)[number];

export interface MonitoringSettings {
  autoRescanEnabled: boolean;
  frequency: ScanFrequency;
  autoSubmitRemovals: boolean;
  desktopNotifications: boolean;
  relistAlerts: boolean;
  lastFullScanAt: string | null;
  /** Null while automatic rescans are disabled, and until the first full scan. */
  nextScheduledScanAt: string | null;
}

export type MonitoringSettingsUpdate = Partial<
  Omit<MonitoringSettings, 'lastFullScanAt' | 'nextScheduledScanAt'>
>;

// ---------------------------------------------------------------- Anti-honeypot safety

export interface SafetySettings {
  /** Flag or block opt-out URLs/emails whose domain does not match the broker's root domain or audited parent portals. */
  strictDomainMatch: boolean;
  /** Only allow removal requests / opt-out emails on brokers with a confirmed listing (exposed/relisted/action_required). */
  confirmedListingsOnly: boolean;
  /** Open the broker's root homepage (https://<domain>) instead of a deep opt-out link so you navigate via their official footer. */
  openHomepageFirst: boolean;
  /** Use a Cloaked alias email as the contact/reply address in generated opt-out letters & Mail drafts. */
  useAliasForOptOuts: boolean;
  /** Optional specific alias ID to use when useAliasForOptOuts is enabled; null = first active alias. */
  optOutAliasId: string | null;
  /** Preview newly added brokers and changed opt-out URLs/emails before applying a GitHub registry sync. */
  previewRegistryDiff: boolean;
  /** Fill empty basic fields when a trusted https:// opt-out page has loaded in the guided browser. */
  autoFillOnGuidedLoad: boolean;
}

export type SafetySettingsUpdate = Partial<SafetySettings>;

// ---------------------------------------------------------------- Email opt-outs

export interface EmailOptOutPayload extends OptOutContact {
  to: string;
  subject: string;
  body: string;
  /** Opens the message as a draft in the default mail app. */
  mailtoUrl: string;
}

export const EMAIL_OPT_OUT_METHODS = ['mailto', 'smtp'] as const;
export type EmailOptOutMethod = (typeof EMAIL_OPT_OUT_METHODS)[number];

export interface EmailOptOutSendResult {
  broker: DataBroker;
  messageId: string;
}

/** Mail server used to send opt-out requests. The password itself is never returned. */
export interface SmtpSettings {
  enabled: boolean;
  host: string;
  port: number;
  /** TLS from the start (usually port 465). Otherwise the connection has to upgrade with STARTTLS. */
  secure: boolean;
  username: string;
  fromEmail: string;
  hasPassword: boolean;
}

export type SmtpSettingsUpdate = Partial<Omit<SmtpSettings, 'hasPassword'>> & {
  /** Encrypted by the system keychain before it is stored. An empty string removes it. */
  password?: string;
};

// ---------------------------------------------------------------- Aliases

export const ALIAS_CATEGORIES = [
  'shopping',
  'finance',
  'social',
  'travel',
  'health',
  'utilities',
  'other',
] as const;
export type AliasCategory = (typeof ALIAS_CATEGORIES)[number];

export const ALIAS_STATUSES = ['active', 'muted', 'burned'] as const;
export type AliasStatus = (typeof ALIAS_STATUSES)[number];

export interface AliasCredentials {
  email: string;
  phone: string;
  username: string;
  password: string;
}

export interface CloakedAlias extends AliasCredentials {
  id: string;
  label: string;
  category: AliasCategory;
  website?: string;
  status: AliasStatus;
  forwardEmail: boolean;
  forwardSms: boolean;
  forwardedCount: number;
  blockedCount: number;
  notes?: string;
  createdAt: string;
  lastUsedAt?: string;
}

export interface AliasFilter {
  search?: string;
  status?: AliasStatus;
  category?: AliasCategory;
}

/** Credentials left out are generated. */
export interface CreateAliasInput extends Partial<AliasCredentials> {
  label: string;
  category?: AliasCategory;
  website?: string;
  forwardEmail?: boolean;
  forwardSms?: boolean;
  notes?: string;
}

export interface UpdateAliasInput {
  label?: string;
  category?: AliasCategory;
  /** An empty string clears the website. */
  website?: string;
  status?: AliasStatus;
  forwardEmail?: boolean;
  forwardSms?: boolean;
  notes?: string;
  username?: string;
  password?: string;
  /** Replace the password with a freshly generated one. */
  regeneratePassword?: boolean;
}

// ---------------------------------------------------------------- Dark web

export const BREACH_SEVERITIES = ['critical', 'high', 'medium'] as const;
export type BreachSeverity = (typeof BREACH_SEVERITIES)[number];

export const BREACH_STATUSES = ['unresolved', 'in_remediation', 'resolved'] as const;
export type BreachStatus = (typeof BREACH_STATUSES)[number];

export interface BreachChecklistItem {
  id: string;
  label: string;
  completed: boolean;
}

export interface DarkWebBreach {
  id: string;
  sourceName: string;
  domain: string;
  breachDate: string;
  discoveredAt: string;
  severity: BreachSeverity;
  exposedIdentifier: string;
  exposedDataTypes: string[];
  status: BreachStatus;
  checklist: BreachChecklistItem[];
  description: string;
}

export interface BreachFilter {
  status?: BreachStatus;
  severity?: BreachSeverity;
}

/**
 * Toggle one checklist item (status then follows the checklist), or set the status directly:
 * `resolved` completes every item and `unresolved` resets them.
 */
export interface BreachUpdate {
  checklistItemId?: string;
  completed?: boolean;
  status?: BreachStatus;
}

export interface DarkWebScanResult {
  scannedAt: string;
  identifiersScanned: string[];
  newBreaches: DarkWebBreach[];
  unresolvedCount: number;
  summary: string;
}

// ---------------------------------------------------------------- Call & Text Guard

export const GUARD_SENSITIVITIES = ['relaxed', 'balanced', 'strict'] as const;
export type GuardSensitivity = (typeof GUARD_SENSITIVITIES)[number];

export interface CallGuardSettings {
  callScreeningEnabled: boolean;
  textFilterEnabled: boolean;
  blockNeighborSpoofing: boolean;
  /** Screen callers that match no allow rule, whatever their risk score. */
  screenUnknownCallers: boolean;
  blockPhishingLinks: boolean;
  sensitivity: GuardSensitivity;
  screeningGreeting: string;
}

export type CallGuardSettingsUpdate = Partial<CallGuardSettings>;

export const SPAM_KINDS = ['call', 'sms'] as const;
export type SpamKind = (typeof SPAM_KINDS)[number];

export const SPAM_CATEGORIES = [
  'robocall',
  'phishing',
  'telemarketing',
  'scam',
  'spoofed',
  'political',
  'legitimate',
] as const;
export type SpamCategory = (typeof SPAM_CATEGORIES)[number];

export type SpamAction = 'blocked' | 'screened' | 'allowed';

export interface SpamEvent {
  id: string;
  kind: SpamKind;
  fromNumber: string;
  callerLabel: string;
  category: SpamCategory;
  /** 0-100. */
  riskScore: number;
  action: SpamAction;
  /** Why the guard chose this action. */
  reason: string;
  /** SMS body or call transcript. */
  content: string;
  createdAt: string;
}

export type NumberRuleType = 'block' | 'allow';

export interface NumberRule {
  id: string;
  /** Phone number, or a prefix with `*` wildcards such as `+1 888 555 *`. */
  pattern: string;
  type: NumberRuleType;
  label: string;
  hitCount: number;
  createdAt: string;
}

export interface NumberRuleInput {
  pattern: string;
  type: NumberRuleType;
  label?: string;
}

export interface SimulateSpamInput {
  kind?: SpamKind;
  category?: SpamCategory;
  fromNumber?: string;
  content?: string;
}

export interface CallGuardOverview {
  settings: CallGuardSettings;
  rules: NumberRule[];
  /** Newest first, at most 50. */
  recentEvents: SpamEvent[];
  stats: {
    blockedTotal: number;
    blockedLast7Days: number;
    screenedTotal: number;
    allowedTotal: number;
    byCategory: { category: SpamCategory; count: number }[];
  };
}

// ---------------------------------------------------------------- Dashboard

export interface ScoreComponent {
  /** 0-100 before weighting. */
  score: number;
  /** Share of the total; the four weights add up to 100. */
  weight: number;
  /** Contribution to the total score. */
  points: number;
  explanation: string;
}

export interface ScoreBreakdown {
  brokerRemoval: ScoreComponent;
  aliasHygiene: ScoreComponent;
  breachRemediation: ScoreComponent;
  spamProtection: ScoreComponent;
}

export interface TrendPoint {
  /** First day of the bucket, YYYY-MM-DD (UTC). */
  date: string;
  label: string;
  requested: number;
  removed: number;
  relisted: number;
}

export interface ActivityItem {
  id: string;
  kind: 'broker' | 'breach' | 'alias' | 'spam';
  entityId: string;
  title: string;
  description: string;
  createdAt: string;
}

export interface DashboardOverview {
  isProfileConfigured: boolean;
  isDemoMode: boolean;
  /** 0-100. */
  privacyScore: number;
  scoreBreakdown: ScoreBreakdown;
  totalBrokers: number;
  brokersByStatus: Record<BrokerStatus, number>;
  /** Unscanned, skipped, manual-check and defunct brokers are neither open nor resolved. */
  brokersByCategory: Record<BrokerCategory, { total: number; open: number; resolved: number }>;
  /** Exposed or relisted `basic` brokers. */
  basicOpenCount: number;
  /** Exposed, relisted or action-required `sensitive` brokers. */
  sensitiveOpenCount: number;
  skippedBrokersCount: number;
  /** Fields on listings that are not yet removed, most common first. */
  exposedFieldCounts: { field: string; count: number }[];
  removalTrend: {
    /** Last 8 weeks, oldest first. */
    weekly: TrendPoint[];
    /** Last 30 days, oldest first. */
    daily: TrendPoint[];
  };
  /** When every open listing should be gone; null when nothing is open. */
  estimatedCompletionDate: string | null;
  recentActivity: ActivityItem[];
  actionRequiredCount: number;
  activeAliasesCount: number;
  unresolvedBreachesCount: number;
  blockedSpamCount: number;
  lastFullScanAt: string | null;
  nextScheduledScanAt: string | null;
}

// ---------------------------------------------------------------- Reports & setup

export type ReportFormat = 'json' | 'html';

export interface PrivacyReport {
  generatedAt: string;
  disclosure: string;
  /** With `ssnLast4` and `driversLicenseLast4` redacted. */
  profile: ProtectedProfile;
  overview: DashboardOverview;
  brokers: DataBroker[];
  breaches: DarkWebBreach[];
  /** Passwords are never included in reports. */
  aliases: Omit<CloakedAlias, 'password'>[];
  callGuard: CallGuardOverview['stats'];
}

export interface ReportExport {
  format: ReportFormat;
  filename: string;
  mimeType: string;
  content: string;
  generatedAt: string;
}

export interface ReportSaveResult {
  saved: boolean;
  /** Set when `saved` is true; false means the dialog was cancelled. */
  filePath?: string;
}

export interface McpSetupInfo {
  dbPath: string;
  mcpServerPath: string;
  /** Runtime for the MCP server: Node >= 22.13, or this app's own binary when none is installed. */
  nodePath: string;
  /** Copy-ready `mcpServers` JSON. */
  configJson: string;
  isBuilt: boolean;
  toolCount: number;
}

// ---------------------------------------------------------------- Renderer API

/** Exposed to the renderer as `window.cloaked`. Rejections carry a readable `message`. */
export interface CloakedApi {
  getOverview(): Promise<DashboardOverview>;

  getProfile(): Promise<ProtectedProfile>;
  updateProfile(input: ProfileUpdate): Promise<ProtectedProfile>;
  /** Erases everything and returns to an empty profile with every broker unscanned. */
  resetToFresh(): Promise<ProtectedProfile>;
  /** Erases everything and loads the fictional sample data. */
  loadDemoData(): Promise<DashboardOverview>;

  listBrokers(filter?: BrokerFilter): Promise<DataBroker[]>;
  getBrokerDetail(brokerId: string): Promise<BrokerDetailResponse>;
  addCustomBroker(input: CustomBrokerInput): Promise<DataBroker>;
  /** Rejects for a `sensitive` broker unless `confirmSensitiveSharing` is true. */
  requestRemoval(brokerId: string, input?: RequestRemovalInput): Promise<DataBroker>;
  /** Records the decision not to share what the broker asks for. A removal can still be requested later. */
  skipBroker(brokerId: string, input?: SkipBrokerInput): Promise<DataBroker>;
  bulkRemoveExposed(input?: BulkRemovalInput): Promise<BulkRemovalResult>;
  completeVerification(brokerId: string, input?: VerificationInput): Promise<DataBroker>;
  /** Checks one broker on its live site. */
  rescanBroker(brokerId: string): Promise<BrokerRescanResult>;
  /** Records what the user saw on the broker's site. */
  recordManualCheck(brokerId: string, input: ManualCheckInput): Promise<DataBroker>;
  /** Records that an email address was submitted to the broker, or when it was last. Leaves the status as it is. */
  recordEmailSubmission(brokerId: string, input: EmailSubmissionInput): Promise<DataBroker>;
  /** Takes back a submission that was recorded by mistake. */
  removeEmailSubmission(brokerId: string, email: string): Promise<DataBroker>;
  updateBroker(brokerId: string, input: BrokerUpdate): Promise<DataBroker>;
  simulateBrokerResponses(input?: SimulateResponsesInput): Promise<SimulateResponsesResult>;

  getRegistrySyncStatus(): Promise<RegistrySyncStatus>;
  /**
   * Imports the open-source broker registry: adds the brokers that are missing and refreshes registry details of the
   * others. Statuses, notes, exposure and removal history are never changed. Sends nothing about the user.
   */
  syncBrokerRegistry(input?: RegistrySyncInput): Promise<RegistrySyncResult>;
  /** Downloads the registry and compares it with the tracked brokers, without saving anything. */
  previewRegistrySync(input?: RegistryPreviewInput): Promise<RegistrySyncPreview>;

  /** Opens opt-out links to see whether they still work and stay on the broker's domain. Sends nothing about the user. */
  checkOptOutLinks(input?: OptOutCheckInput): Promise<LinkCheckBatchResult>;
  /** Compares opt-out pages with how they looked last time. Sends nothing about the user. */
  checkOptOutPageChanges(input?: OptOutCheckInput): Promise<PageMonitorBatchResult>;
  /** Clears `pageChangeSummary` once the user has reviewed it. */
  acknowledgePageChange(brokerId: string): Promise<DataBroker>;
  /** Removed listings that are due, or will be due, for a check whether they are back. */
  getRecheckSchedule(): Promise<RecheckScheduleResponse>;

  getSafetySettings(): Promise<SafetySettings>;
  updateSafetySettings(input: SafetySettingsUpdate): Promise<SafetySettings>;

  /** Rejects when no address is known and none is given. */
  getEmailOptOutPayload(brokerId: string, overrideTo?: string): Promise<EmailOptOutPayload>;
  /**
   * Records a request the user sent themselves, which puts the removal in progress. The addresses that the letter
   * gives count as submitted: those of the profile, or the alias in use, unless `submittedEmail` names another.
   */
  markEmailOptOutSent(
    brokerId: string,
    toEmail: string,
    method: EmailOptOutMethod,
    messageId?: string,
    submittedEmail?: string,
  ): Promise<DataBroker>;
  /**
   * Opens a draft in the default mail app. Nothing is recorded: the user may still decide not to send it.
   * With `strictDomainMatch`, an address on a foreign domain needs `allowCrossDomain`.
   */
  openMailtoOptOut(brokerId: string, overrideTo?: string, input?: EmailDraftInput): Promise<{ opened: boolean; to: string }>;
  /** Sends the request and records it. A `sensitive` broker needs `confirmSensitiveSharing`, a foreign domain `allowCrossDomain`. */
  sendEmailOptOutSmtp(brokerId: string, overrideTo?: string, input?: EmailSendInput): Promise<EmailOptOutSendResult>;
  getSmtpSettings(): Promise<SmtpSettings>;
  saveSmtpSettings(input: SmtpSettingsUpdate): Promise<SmtpSettings>;
  /** Signs in to the saved mail server without sending anything. Rejects with the reason if that fails. */
  testSmtpConnection(): Promise<{ ok: true }>;

  /** Finds the brokers that index a phone, email, name or address, and can save it. */
  quickLookup(input: QuickLookupInput): Promise<QuickLookupResult>;

  /** Searches the live broker sites for the profile, which tells them what is being looked up. */
  runExposureScan(): Promise<ScanResult>;
  /** Checks the live sites of removed listings for data that has reappeared. */
  runRescanCheck(): Promise<RescanResult>;
  getMonitoringSettings(): Promise<MonitoringSettings>;
  updateMonitoringSettings(input: MonitoringSettingsUpdate): Promise<MonitoringSettings>;

  listAliases(filter?: AliasFilter): Promise<CloakedAlias[]>;
  /** Preview credentials without saving anything. */
  generateAliasCredentials(label?: string): Promise<AliasCredentials>;
  createAlias(input: CreateAliasInput): Promise<CloakedAlias>;
  updateAlias(aliasId: string, input: UpdateAliasInput): Promise<CloakedAlias>;
  deleteAlias(aliasId: string): Promise<{ deletedId: string }>;

  listBreaches(filter?: BreachFilter): Promise<DarkWebBreach[]>;
  updateBreach(breachId: string, input: BreachUpdate): Promise<DarkWebBreach>;
  runDarkWebScan(): Promise<DarkWebScanResult>;

  getCallGuardOverview(): Promise<CallGuardOverview>;
  updateCallGuardSettings(input: CallGuardSettingsUpdate): Promise<CallGuardSettings>;
  addNumberRule(input: NumberRuleInput): Promise<NumberRule>;
  removeNumberRule(ruleId: string): Promise<{ deletedId: string }>;
  simulateSpamEvent(input?: SimulateSpamInput): Promise<SpamEvent>;

  exportReport(format: ReportFormat): Promise<ReportExport>;
  /** Opens the native save dialog. */
  exportReportToFile(format: ReportFormat): Promise<ReportSaveResult>;
  getMcpSetupInfo(): Promise<McpSetupInfo>;
  /** Opens an `https:` address in the default browser and rejects any other. */
  openExternalUrl(url: string): Promise<{ opened: boolean }>;
  /** Shows a broker's page in the app's own browser window, with tools to fill in basic info and record the outcome. */
  openGuidedBrowser(input: GuidedBrowserInput): Promise<{ opened: boolean; url: string }>;

  /** Fires after any change to the database, including changes made by the MCP server. */
  onDataChanged(cb: () => void): () => void;
  /** Fires with one of the values in `ROUTES` (shared/ipc.ts). */
  onNavigate(cb: (route: string) => void): () => void;
  /** Fires when the menu or tray asks the UI to start an exposure scan. */
  onTriggerScan(cb: () => void): () => void;
  /** Fires as an exposure scan finishes each broker. */
  onScanProgress(cb: (progress: ScanProgressEvent) => void): () => void;
}
