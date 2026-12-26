/** Conversions between database rows and domain objects. */
import type {
  BrokerEvent,
  CallGuardSettings,
  CloakedAlias,
  DarkWebBreach,
  DataBroker,
  EmailSubmission,
  MonitoringSettings,
  NumberRule,
  OptOutSnapshot,
  ProtectedProfile,
  SafetySettings,
  SmtpSettings,
  SpamEvent,
} from '../shared/types';
import type { Row, RowInput } from './db';
import { nextRecheckDueAt } from './editorial';
import { asksMoreThanExposed } from './exposure';

/** Primary key of the single row in the profile and settings tables. */
export const SINGLETON_ID = 'primary';

const text = (row: Row, column: string) => row[column] as string;
const optional = (row: Row, column: string) => (row[column] as string | null) ?? undefined;
const nullable = (row: Row, column: string) => (row[column] as string | null) ?? null;
const number = (row: Row, column: string) => Number(row[column]);
const optionalNumber = (row: Row, column: string) => (row[column] === null ? undefined : Number(row[column]));
const bool = (row: Row, column: string) => row[column] === 1;
const json = <T>(row: Row, column: string) => JSON.parse(row[column] as string) as T;

export const profileFromRow = (row: Row): ProtectedProfile => ({
  id: text(row, 'id'),
  isConfigured: bool(row, 'is_configured'),
  isDemo: bool(row, 'is_demo'),
  fullName: text(row, 'full_name'),
  formerNames: json(row, 'former_names'),
  dob: text(row, 'dob'),
  addresses: json(row, 'addresses'),
  phones: json(row, 'phones'),
  emails: json(row, 'emails'),
  relatives: json(row, 'relatives'),
  employers: json(row, 'employers'),
  ssnLast4: optional(row, 'ssn_last4'),
  driversLicenseState: optional(row, 'drivers_license_state'),
  driversLicenseLast4: optional(row, 'drivers_license_last4'),
  updatedAt: text(row, 'updated_at'),
});

export const profileToRow = (p: ProtectedProfile): RowInput => ({
  id: p.id,
  is_configured: p.isConfigured ? 1 : 0,
  is_demo: p.isDemo ? 1 : 0,
  full_name: p.fullName,
  former_names: JSON.stringify(p.formerNames),
  dob: p.dob,
  addresses: JSON.stringify(p.addresses),
  phones: JSON.stringify(p.phones),
  emails: JSON.stringify(p.emails),
  relatives: JSON.stringify(p.relatives),
  employers: JSON.stringify(p.employers),
  ssn_last4: p.ssnLast4 ?? null,
  drivers_license_state: p.driversLicenseState ?? null,
  drivers_license_last4: p.driversLicenseLast4 ?? null,
  updated_at: p.updatedAt,
});

export const emailSubmissionFromRow = (row: Row): EmailSubmission => ({
  email: text(row, 'email'),
  submittedAt: text(row, 'submitted_at'),
  method: text(row, 'method') as EmailSubmission['method'],
});

/** The submissions are in a table of their own. */
export const brokerFromRow = (row: Row, submittedEmails: EmailSubmission[] = []): DataBroker => ({
  id: text(row, 'id'),
  name: text(row, 'name'),
  domain: text(row, 'domain'),
  category: text(row, 'category') as DataBroker['category'],
  riskLevel: text(row, 'risk_level') as DataBroker['riskLevel'],
  status: text(row, 'status') as DataBroker['status'],
  optOutMethod: text(row, 'opt_out_method') as DataBroker['optOutMethod'],
  avgRemovalDays: number(row, 'avg_removal_days'),
  removalTier: text(row, 'removal_tier') as DataBroker['removalTier'],
  requiredInfoToRemove: json(row, 'required_info_to_remove'),
  sharingRiskNote: text(row, 'sharing_risk_note'),
  asksMoreThanExposed: asksMoreThanExposed(json(row, 'required_info_to_remove'), json(row, 'exposed_fields')),
  exposedFields: json(row, 'exposed_fields'),
  exposedDataPreview: json(row, 'exposed_data_preview'),
  actionRequiredReason: optional(row, 'action_required_reason'),
  actionRequiredSteps:
    row.action_required_steps === null ? undefined : json(row, 'action_required_steps'),
  lastScannedAt: text(row, 'last_scanned_at'),
  requestSentAt: optional(row, 'request_sent_at'),
  removedAt: optional(row, 'removed_at'),
  estimatedCompletionAt: optional(row, 'estimated_completion_at'),
  reappearanceCount: number(row, 'reappearance_count'),
  isCustom: bool(row, 'is_custom'),
  notes: optional(row, 'notes'),
  privacyEmail: optional(row, 'privacy_email'),
  hasPublicSearch: bool(row, 'has_public_search'),
  lastCheckOutcome: optional(row, 'last_check_outcome') as DataBroker['lastCheckOutcome'],
  lastCheckNote: optional(row, 'last_check_note'),
  checkedUrl: optional(row, 'checked_url'),
  optOutUrl: optional(row, 'opt_out_url'),
  instructionsMd: optional(row, 'instructions_md'),
  requiresCaptcha: bool(row, 'requires_captcha'),
  requiresId: bool(row, 'requires_id'),
  requiresPhone: bool(row, 'requires_phone'),
  chargesFee: bool(row, 'charges_fee'),
  lastVerifiedAt: optional(row, 'last_verified_at'),
  registrySource: optional(row, 'registry_source'),
  priority: text(row, 'priority') as DataBroker['priority'],
  automationTier: text(row, 'automation_tier') as DataBroker['automationTier'],
  readdDays: number(row, 'readd_days'),
  nextRecheckDueAt: nextRecheckDueAt({
    status: text(row, 'status') as DataBroker['status'],
    removedAt: optional(row, 'removed_at'),
    readdDays: number(row, 'readd_days'),
  }),
  caDropEligible: bool(row, 'ca_drop_eligible'),
  linkStatus: text(row, 'link_status') as DataBroker['linkStatus'],
  linkHttpStatus: optionalNumber(row, 'link_http_status'),
  linkFinalUrl: optional(row, 'link_final_url'),
  linkCheckedAt: optional(row, 'link_checked_at'),
  linkRedirectWarning: optional(row, 'link_redirect_warning'),
  pageChangedAt: optional(row, 'page_changed_at'),
  pageChangeSummary: optional(row, 'page_change_summary'),
  submittedEmails,
});

export const brokerToRow = (b: DataBroker): RowInput => ({
  id: b.id,
  name: b.name,
  domain: b.domain,
  category: b.category,
  risk_level: b.riskLevel,
  status: b.status,
  opt_out_method: b.optOutMethod,
  avg_removal_days: b.avgRemovalDays,
  removal_tier: b.removalTier,
  required_info_to_remove: JSON.stringify(b.requiredInfoToRemove),
  sharing_risk_note: b.sharingRiskNote,
  exposed_fields: JSON.stringify(b.exposedFields),
  exposed_data_preview: JSON.stringify(b.exposedDataPreview),
  action_required_reason: b.actionRequiredReason ?? null,
  action_required_steps: b.actionRequiredSteps ? JSON.stringify(b.actionRequiredSteps) : null,
  last_scanned_at: b.lastScannedAt,
  request_sent_at: b.requestSentAt ?? null,
  removed_at: b.removedAt ?? null,
  estimated_completion_at: b.estimatedCompletionAt ?? null,
  reappearance_count: b.reappearanceCount,
  is_custom: b.isCustom ? 1 : 0,
  notes: b.notes ?? null,
  privacy_email: b.privacyEmail ?? null,
  has_public_search: b.hasPublicSearch ? 1 : 0,
  last_check_outcome: b.lastCheckOutcome ?? null,
  last_check_note: b.lastCheckNote ?? null,
  checked_url: b.checkedUrl ?? null,
  opt_out_url: b.optOutUrl ?? null,
  instructions_md: b.instructionsMd ?? null,
  requires_captcha: b.requiresCaptcha ? 1 : 0,
  requires_id: b.requiresId ? 1 : 0,
  requires_phone: b.requiresPhone ? 1 : 0,
  charges_fee: b.chargesFee ? 1 : 0,
  last_verified_at: b.lastVerifiedAt ?? null,
  registry_source: b.registrySource ?? null,
  priority: b.priority,
  automation_tier: b.automationTier,
  readd_days: b.readdDays,
  ca_drop_eligible: b.caDropEligible ? 1 : 0,
  link_status: b.linkStatus,
  link_http_status: b.linkHttpStatus ?? null,
  link_final_url: b.linkFinalUrl ?? null,
  link_checked_at: b.linkCheckedAt ?? null,
  link_redirect_warning: b.linkRedirectWarning ?? null,
  page_changed_at: b.pageChangedAt ?? null,
  page_change_summary: b.pageChangeSummary ?? null,
});

export const snapshotFromRow = (row: Row): OptOutSnapshot => ({
  finalUrl: text(row, 'final_url'),
  httpStatus: optionalNumber(row, 'http_status'),
  textHash: text(row, 'text_hash'),
  formFields: json(row, 'form_fields'),
  hasCaptcha: bool(row, 'has_captcha'),
  botBlocked: bool(row, 'bot_blocked'),
});

export const snapshotToRow = (s: OptOutSnapshot, id: string, brokerId: string, capturedAt: string): RowInput => ({
  id,
  broker_id: brokerId,
  final_url: s.finalUrl,
  http_status: s.httpStatus ?? null,
  text_hash: s.textHash,
  form_fields: JSON.stringify(s.formFields),
  has_captcha: s.hasCaptcha ? 1 : 0,
  bot_blocked: s.botBlocked ? 1 : 0,
  captured_at: capturedAt,
});

/** Expects `broker_name` to be joined in. */
export const brokerEventFromRow = (row: Row): BrokerEvent => ({
  id: text(row, 'id'),
  brokerId: text(row, 'broker_id'),
  brokerName: text(row, 'broker_name'),
  eventType: text(row, 'event_type') as BrokerEvent['eventType'],
  title: text(row, 'title'),
  description: text(row, 'description'),
  createdAt: text(row, 'created_at'),
});

export const brokerEventToRow = (e: Omit<BrokerEvent, 'brokerName'>): RowInput => ({
  id: e.id,
  broker_id: e.brokerId,
  event_type: e.eventType,
  title: e.title,
  description: e.description,
  created_at: e.createdAt,
});

export const aliasFromRow = (row: Row): CloakedAlias => ({
  id: text(row, 'id'),
  label: text(row, 'label'),
  category: text(row, 'category') as CloakedAlias['category'],
  website: optional(row, 'website'),
  email: text(row, 'email'),
  phone: text(row, 'phone'),
  username: text(row, 'username'),
  password: text(row, 'password'),
  status: text(row, 'status') as CloakedAlias['status'],
  forwardEmail: bool(row, 'forward_email'),
  forwardSms: bool(row, 'forward_sms'),
  forwardedCount: number(row, 'forwarded_count'),
  blockedCount: number(row, 'blocked_count'),
  notes: optional(row, 'notes'),
  createdAt: text(row, 'created_at'),
  lastUsedAt: optional(row, 'last_used_at'),
});

export const aliasToRow = (a: CloakedAlias): RowInput => ({
  id: a.id,
  label: a.label,
  category: a.category,
  website: a.website ?? null,
  email: a.email,
  phone: a.phone,
  username: a.username,
  password: a.password,
  status: a.status,
  forward_email: a.forwardEmail ? 1 : 0,
  forward_sms: a.forwardSms ? 1 : 0,
  forwarded_count: a.forwardedCount,
  blocked_count: a.blockedCount,
  notes: a.notes ?? null,
  created_at: a.createdAt,
  last_used_at: a.lastUsedAt ?? null,
});

export const breachFromRow = (row: Row): DarkWebBreach => ({
  id: text(row, 'id'),
  sourceName: text(row, 'source_name'),
  domain: text(row, 'domain'),
  breachDate: text(row, 'breach_date'),
  discoveredAt: text(row, 'discovered_at'),
  severity: text(row, 'severity') as DarkWebBreach['severity'],
  exposedIdentifier: text(row, 'exposed_identifier'),
  exposedDataTypes: json(row, 'exposed_data_types'),
  status: text(row, 'status') as DarkWebBreach['status'],
  checklist: json(row, 'checklist'),
  description: text(row, 'description'),
});

export const breachToRow = (b: DarkWebBreach): RowInput => ({
  id: b.id,
  source_name: b.sourceName,
  domain: b.domain,
  breach_date: b.breachDate,
  discovered_at: b.discoveredAt,
  severity: b.severity,
  exposed_identifier: b.exposedIdentifier,
  exposed_data_types: JSON.stringify(b.exposedDataTypes),
  status: b.status,
  checklist: JSON.stringify(b.checklist),
  description: b.description,
});

export const callGuardSettingsFromRow = (row: Row): CallGuardSettings => ({
  callScreeningEnabled: bool(row, 'call_screening_enabled'),
  textFilterEnabled: bool(row, 'text_filter_enabled'),
  blockNeighborSpoofing: bool(row, 'block_neighbor_spoofing'),
  screenUnknownCallers: bool(row, 'screen_unknown_callers'),
  blockPhishingLinks: bool(row, 'block_phishing_links'),
  sensitivity: text(row, 'sensitivity') as CallGuardSettings['sensitivity'],
  screeningGreeting: text(row, 'screening_greeting'),
});

export const callGuardSettingsToRow = (s: CallGuardSettings): RowInput => ({
  id: SINGLETON_ID,
  call_screening_enabled: s.callScreeningEnabled ? 1 : 0,
  text_filter_enabled: s.textFilterEnabled ? 1 : 0,
  block_neighbor_spoofing: s.blockNeighborSpoofing ? 1 : 0,
  screen_unknown_callers: s.screenUnknownCallers ? 1 : 0,
  block_phishing_links: s.blockPhishingLinks ? 1 : 0,
  sensitivity: s.sensitivity,
  screening_greeting: s.screeningGreeting,
});

export const spamEventFromRow = (row: Row): SpamEvent => ({
  id: text(row, 'id'),
  kind: text(row, 'kind') as SpamEvent['kind'],
  fromNumber: text(row, 'from_number'),
  callerLabel: text(row, 'caller_label'),
  category: text(row, 'category') as SpamEvent['category'],
  riskScore: number(row, 'risk_score'),
  action: text(row, 'action') as SpamEvent['action'],
  reason: text(row, 'reason'),
  content: text(row, 'content'),
  createdAt: text(row, 'created_at'),
});

export const spamEventToRow = (e: SpamEvent): RowInput => ({
  id: e.id,
  kind: e.kind,
  from_number: e.fromNumber,
  caller_label: e.callerLabel,
  category: e.category,
  risk_score: e.riskScore,
  action: e.action,
  reason: e.reason,
  content: e.content,
  created_at: e.createdAt,
});

export const numberRuleFromRow = (row: Row): NumberRule => ({
  id: text(row, 'id'),
  pattern: text(row, 'pattern'),
  type: text(row, 'type') as NumberRule['type'],
  label: text(row, 'label'),
  hitCount: number(row, 'hit_count'),
  createdAt: text(row, 'created_at'),
});

export const numberRuleToRow = (r: NumberRule): RowInput => ({
  id: r.id,
  pattern: r.pattern,
  type: r.type,
  label: r.label,
  hit_count: r.hitCount,
  created_at: r.createdAt,
});

export const monitoringFromRow = (row: Row): MonitoringSettings => ({
  autoRescanEnabled: bool(row, 'auto_rescan_enabled'),
  frequency: text(row, 'frequency') as MonitoringSettings['frequency'],
  autoSubmitRemovals: bool(row, 'auto_submit_removals'),
  desktopNotifications: bool(row, 'desktop_notifications'),
  relistAlerts: bool(row, 'relist_alerts'),
  lastFullScanAt: nullable(row, 'last_full_scan_at'),
  nextScheduledScanAt: nullable(row, 'next_scheduled_scan_at'),
});

export const monitoringToRow = (m: MonitoringSettings): RowInput => ({
  id: SINGLETON_ID,
  auto_rescan_enabled: m.autoRescanEnabled ? 1 : 0,
  frequency: m.frequency,
  auto_submit_removals: m.autoSubmitRemovals ? 1 : 0,
  desktop_notifications: m.desktopNotifications ? 1 : 0,
  relist_alerts: m.relistAlerts ? 1 : 0,
  last_full_scan_at: m.lastFullScanAt,
  next_scheduled_scan_at: m.nextScheduledScanAt,
});

export const safetySettingsFromRow = (row: Row): SafetySettings => ({
  strictDomainMatch: bool(row, 'strict_domain_match'),
  confirmedListingsOnly: bool(row, 'confirmed_listings_only'),
  openHomepageFirst: bool(row, 'open_homepage_first'),
  useAliasForOptOuts: bool(row, 'use_alias_for_opt_outs'),
  optOutAliasId: nullable(row, 'opt_out_alias_id'),
  previewRegistryDiff: bool(row, 'preview_registry_diff'),
  autoFillOnGuidedLoad: bool(row, 'auto_fill_on_guided_load'),
});

export const safetySettingsToRow = (s: SafetySettings): RowInput => ({
  id: SINGLETON_ID,
  strict_domain_match: s.strictDomainMatch ? 1 : 0,
  confirmed_listings_only: s.confirmedListingsOnly ? 1 : 0,
  open_homepage_first: s.openHomepageFirst ? 1 : 0,
  use_alias_for_opt_outs: s.useAliasForOptOuts ? 1 : 0,
  opt_out_alias_id: s.optOutAliasId,
  preview_registry_diff: s.previewRegistryDiff ? 1 : 0,
  auto_fill_on_guided_load: s.autoFillOnGuidedLoad ? 1 : 0,
});

export const smtpSettingsFromRow = (row: Row): SmtpSettings => ({
  enabled: bool(row, 'enabled'),
  host: text(row, 'host'),
  port: number(row, 'port'),
  secure: bool(row, 'secure'),
  username: text(row, 'username'),
  fromEmail: text(row, 'from_email'),
  hasPassword: Boolean(row.encrypted_password_b64),
});

export const smtpSettingsToRow = (s: SmtpSettings, encryptedPasswordB64: string | null): RowInput => ({
  id: SINGLETON_ID,
  enabled: s.enabled ? 1 : 0,
  host: s.host,
  port: s.port,
  secure: s.secure ? 1 : 0,
  username: s.username,
  from_email: s.fromEmail,
  encrypted_password_b64: encryptedPasswordB64,
});
