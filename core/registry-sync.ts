/**
 * Reads the open-source broker registry from GitHub, or from the copy bundled with the app, and turns its entries
 * into brokers of ours. Its data is third-party text: links and addresses are checked, and malformed entries skipped.
 * The data has to match the content hash that the registry publishes in its manifest.
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { REGISTRY_MANIFEST_URL, REGISTRY_RAW_URL } from '../shared/registry';
import {
  AUTOMATION_TIERS,
  type AutomationTier,
  BROKER_PRIORITIES,
  type BrokerCategory,
  type BrokerPriority,
  type DataBroker,
  type LinkStatus,
  type OptOutMethod,
  type RegistryDataset,
  type RiskLevel,
} from '../shared/types';
import { DEFAULT_READD_DAYS, defaultAutomationTier, defaultPriority, isCaDropEligible } from './editorial';
import { asksForSensitiveInfo } from './exposure';
import { ValidationError, domainSchema, emailSchema } from './schemas';

export { REGISTRY_LICENSE, REGISTRY_MANIFEST_URL, REGISTRY_RAW_URL, REGISTRY_REPO } from '../shared/registry';
/** Recorded as the source of data that did not come from GitHub. */
export const REGISTRY_BUNDLED_URL = 'bundled:core/data/github-registry.json';

const FETCH_TIMEOUT_MS = 10_000;

const flag = z.boolean().catch(false);
const text = z.string().trim().catch('');
const list = z
  .array(z.unknown())
  .catch([])
  .transform((items) => items.filter((item): item is string => typeof item === 'string' && item.trim() !== ''));

/** Only a name and a domain are needed. Anything else that is missing or of the wrong type counts as not given. */
export const registryRecordSchema = z.object({
  name: z.string().trim().min(1).max(300),
  domain: domainSchema,
  category: text,
  people_search: flag,
  priority: text,
  /** How much of the opt-out can be automated. Not the same as our removal tier. */
  tier: text,
  method: text,
  opt_out_url: text,
  opt_out_email: text,
  captcha: flag,
  id_required: flag,
  phone_required: flag,
  charges_fee: flag,
  required_fields: list,
  legal_basis: list,
  /** Days until the broker may list somebody again. Null in most entries. The limit keeps dates in range. */
  readd_days: z.number().int().min(1).max(36_500).catch(DEFAULT_READD_DAYS),
  last_verified: z.iso.date().optional().catch(undefined),
  /** How the broker confirms a request, such as `email_confirm` or `id_upload`. */
  verification: text,
  link_status: text,
  notes: text,
  instructions_md: text,
});
type RegistryRecord = z.output<typeof registryRecordSchema>;

/** What the registry says about a broker. It knows nothing about the user. */
export type RegistryBroker = Pick<
  DataBroker,
  | 'name'
  | 'domain'
  | 'category'
  | 'riskLevel'
  | 'optOutMethod'
  | 'removalTier'
  | 'requiredInfoToRemove'
  | 'sharingRiskNote'
  | 'privacyEmail'
  | 'hasPublicSearch'
  | 'optOutUrl'
  | 'instructionsMd'
  | 'requiresCaptcha'
  | 'requiresId'
  | 'requiresPhone'
  | 'chargesFee'
  | 'lastVerifiedAt'
  | 'priority'
  | 'automationTier'
  | 'readdDays'
  | 'caDropEligible'
  | 'linkStatus'
>;

export interface Registry {
  brokers: RegistryBroker[];
  /** Entries that were malformed, or repeated a domain. */
  skippedCount: number;
}

// ---------------------------------------------------------------- Mapping

/** The registry has about 85 categories, several of them combinations, so the first match decides. */
const CATEGORY_RULES: [pattern: RegExp, category: BrokerCategory][] = [
  [/people_search|personal_information|caller_id|facial_recognition|genealogy|^directory$/, 'people_search'],
  [/ad_?tech|advertis|audience|^identity_resolution/, 'marketing_adtech'],
  [/background|tenant|skip_trace|identity_(verif|risk|intell|data)|risk_and_identity/, 'background_check'],
  [/b2b|lead|business_directory|recruit|talent|media_database|enrichment/, 'b2b_leadgen'],
  [/credit|financ|wealth|insurance|benefits/, 'financial_credit'],
  [/property|real_estate|voter|mugshot|license_registry|public_record|court/, 'public_records'],
];

const toCategory = ({ category, people_search }: RegistryRecord): BrokerCategory => {
  const key = category.toLowerCase().replace(/[\s-]+/g, '_');
  const match = CATEGORY_RULES.find(([pattern]) => pattern.test(key));
  // What is left are general data sellers, unless people can be looked up there.
  return match?.[1] ?? (people_search ? 'people_search' : 'marketing_adtech');
};

const FIELD_LABELS: Record<string, string> = {
  full_name: 'Full Name',
  email: 'Email Address (alias recommended)',
  address: 'Current Address',
  phone: 'Phone Number',
  listing_url: 'Listing URL',
  dob: 'Date of Birth',
  ssn: 'SSN',
  gov_id: 'Government ID',
  other: 'Other Details (see instructions)',
};

const toLabel = (field: string): string => {
  const key = field.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return (
    FIELD_LABELS[key] ??
    field
      .trim()
      .replace(/_+/g, ' ')
      .replace(/(?<![\p{L}\p{N}'’])\p{L}/gu, (letter) => letter.toUpperCase())
  );
};

function toRequiredInfo({ required_fields, id_required, phone_required, captcha }: RegistryRecord): string[] {
  const labels = required_fields.map(toLabel);
  if (id_required) labels.push('Government ID');
  if (phone_required) labels.push('Phone Verification');
  if (captcha) labels.push('CAPTCHA');
  return [...new Set(labels)];
}

function toMethod(raw: RegistryRecord, optOutUrl?: string, privacyEmail?: string): OptOutMethod {
  if (raw.id_required || raw.phone_required) return 'manual_verification';
  return raw.method === 'email' || (privacyEmail && !optOutUrl) ? 'ccpa_email' : 'automated_form';
}

function toRiskLevel({ priority, id_required, people_search }: RegistryRecord): RiskLevel {
  if (priority === 'crucial' || priority === 'high' || id_required) return 'high';
  return priority === 'medium' || people_search ? 'medium' : 'low';
}

const toPriority = ({ priority }: RegistryRecord, riskLevel: RiskLevel): BrokerPriority =>
  BROKER_PRIORITIES.find((known) => known === priority.toLowerCase()) ?? defaultPriority(riskLevel);

const toAutomationTier = ({ tier }: RegistryRecord, method: OptOutMethod): AutomationTier =>
  AUTOMATION_TIERS.find((known) => known === tier.toLowerCase()) ?? defaultAutomationTier(method);

const LINK_STATUS_OF: Record<string, LinkStatus> = {
  live: 'ok',
  redirect: 'redirect',
  broken: 'broken',
  'bot-blocked': 'bot_blocked',
};
/** Says nothing about a link that was not usable, because then the app opens another one. */
const toLinkStatus = ({ link_status }: RegistryRecord, optOutUrl?: string): LinkStatus =>
  (optOutUrl && Object.hasOwn(LINK_STATUS_OF, link_status) && LINK_STATUS_OF[link_status]) || 'unknown';

/** The registry marks details that it could not confirm with a `<verify: …>` placeholder, which is not a link. */
function toHttpsUrl(value: string): string | undefined {
  if (/\s/.test(value) || !URL.canParse(value)) return undefined;
  const { protocol, username, password } = new URL(value);
  return protocol === 'https:' && !username && !password ? value : undefined;
}

const MAX_NOTE_LENGTH = 320;

/** The start of the researcher's notes, which can run to pages, cut after a sentence where possible. */
function excerpt(notes: string): string {
  const clean = notes
    .replace(/^MIGRATED (?:research_note:)?\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (clean.length <= MAX_NOTE_LENGTH) return clean;
  const start = clean.slice(0, MAX_NOTE_LENGTH);
  const sentence = /^.{80,}[.!?](?= )/.exec(start)?.[0];
  return sentence ?? `${start.replace(/\s+\S*$/, '')}…`;
}

function toSharingRiskNote(raw: RegistryRecord, requiredInfo: string[]): string {
  const asksFor = (pattern: RegExp) => requiredInfo.some((item) => pattern.test(item));
  const laws = raw.legal_basis.filter((law) => law.toLowerCase() !== 'none').map((law) => law.toUpperCase());
  const asksForId = asksFor(/government id|licen[sc]e|passport/i);
  const cautions = [
    asksForId &&
      'Asks for a government ID. Cover the photo and ID number, and send it only through the broker’s official channel.',
    asksFor(/\bssn\b|social security/i) &&
      'Asks for Social Security number digits. Give no more than the last 4, and only on its official form.',
    asksFor(/date of birth|\bdob\b/i) && 'Asks for your date of birth, which can add an exact date to what it holds.',
    raw.phone_required &&
      'Needs a phone call or phone verification. Use a secondary number if you can, not your main mobile.',
    raw.charges_fee && 'Charges a fee. Check whether a free privacy-law request would do before you pay.',
    !asksForId && /\bid_|identity/i.test(raw.verification) && 'May want to verify your identity before it acts on a request.',
  ].filter(Boolean);
  return [
    ...(cautions.length
      ? cautions
      : ['The registry lists no private information as required. Use a Cloaked alias or a separate inbox, and leave optional fields blank.']),
    laws.length && `Privacy laws listed for this opt-out: ${laws.join(', ')}.`,
    raw.last_verified
      ? `Registry entry last verified on ${raw.last_verified}.`
      : 'The registry has not verified this entry on the live site, so check what the page asks for before you submit anything.',
    raw.link_status === 'broken' && raw.opt_out_url && 'Its last link check could not open the opt-out page.',
    raw.notes && `Registry note: ${excerpt(raw.notes)}`,
  ]
    .filter(Boolean)
    .join(' ');
}

/** Turns one registry entry into broker details, or returns undefined for an entry without a usable name and domain. */
export function mapRegistryBroker(raw: unknown): RegistryBroker | undefined {
  const { data } = registryRecordSchema.safeParse(raw);
  if (!data) return undefined;
  const requiredInfoToRemove = toRequiredInfo(data);
  const optOutUrl = toHttpsUrl(data.opt_out_url);
  const privacyEmail = emailSchema.safeParse(data.opt_out_email).data;
  // Notes for the registry's own editors.
  const instructions = data.instructions_md.replace(/<!--[\s\S]*?(?:-->|$)/g, '').trim();
  const category = toCategory(data);
  const riskLevel = toRiskLevel(data);
  const optOutMethod = toMethod(data, optOutUrl, privacyEmail);
  return {
    name: data.name,
    domain: data.domain,
    category,
    riskLevel,
    optOutMethod,
    removalTier: data.charges_fee || asksForSensitiveInfo(requiredInfoToRemove) ? 'sensitive' : 'basic',
    requiredInfoToRemove,
    sharingRiskNote: toSharingRiskNote(data, requiredInfoToRemove),
    privacyEmail,
    hasPublicSearch: data.people_search,
    optOutUrl,
    instructionsMd: instructions || undefined,
    requiresCaptcha: data.captcha,
    requiresId: data.id_required,
    requiresPhone: data.phone_required,
    chargesFee: data.charges_fee,
    lastVerifiedAt: data.last_verified,
    priority: toPriority(data, riskLevel),
    automationTier: toAutomationTier(data, optOutMethod),
    readdDays: data.readd_days,
    caDropEligible: isCaDropEligible(category, data.legal_basis),
    linkStatus: toLinkStatus(data, optOutUrl),
  };
}

// ---------------------------------------------------------------- Integrity

/** The registry's data is not what its publisher released, so none of it may be imported. */
export class RegistryIntegrityError extends ValidationError {
  override name = 'RegistryIntegrityError';
}

/** JSON without spaces and with sorted keys, as Python's `json.dumps(…, sort_keys=True, ensure_ascii=False)` has it. */
function serialize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(serialize).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const entries = Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${serialize(item)}`).join(',')}}`;
}

/**
 * The text that the registry hashes: its entries by id, without `last_verified`. Must agree byte for byte with
 * `canonical_for_hash` in its scripts/build_brokers.py. A difference can only make a sync fail, never pass.
 */
export function canonicalForHash(brokers: unknown[]): string {
  const idOf = (entry: unknown) => String((entry as { id?: unknown } | null)?.id ?? '');
  const entries = brokers
    .map((entry) => {
      if (entry === null || typeof entry !== 'object') return entry;
      const { last_verified: _lastVerified, ...rest } = entry as Record<string, unknown>;
      return rest;
    })
    .sort((a, b) => (idOf(a) < idOf(b) ? -1 : idOf(a) > idOf(b) ? 1 : 0));
  return serialize(entries);
}

export const registryContentHash = (brokers: unknown[]): string =>
  `sha256:${createHash('sha256').update(canonicalForHash(brokers)).digest('hex')}`;

const contentHash = z.string().regex(/^sha256:[\da-f]{64}$/);
const count = z.number().int().nonnegative().catch(0);
const manifestSchema = z.object({
  content_hash: contentHash,
  dataset_version: z.string().trim().min(1).max(50).nullable().catch(null),
  authored_count: count,
  backlog_count: count,
  unverified_count: count,
});
const hashedPayloadSchema = z.object({ _meta: z.object({ content_hash: contentHash }), brokers: z.array(z.unknown()) });

/** Checks the data against its manifest, and says which edition it is. Throws unless all three hashes agree. */
export function verifyRegistry(payload: unknown, manifest: unknown): RegistryDataset {
  const { data: expected } = manifestSchema.safeParse(manifest);
  const { data: actual } = hashedPayloadSchema.safeParse(payload);
  const reason =
    !expected || !actual
      ? 'its content hash is missing'
      : expected.content_hash !== actual._meta.content_hash
        ? 'its manifest is for another version of the data'
        : registryContentHash(actual.brokers) !== expected.content_hash && 'its content does not match the published hash';
  if (reason) {
    throw new RegistryIntegrityError(
      `Security check failed: the broker registry could not be verified, because ${reason}. Nothing was imported. The data may have been tampered with, or an update may still be spreading: try again in a few minutes, or import the bundled copy.`,
    );
  }
  return {
    datasetVersion: expected!.dataset_version,
    contentHash: expected!.content_hash,
    hashVerified: true,
    authoredCount: expected!.authored_count,
    backlogCount: expected!.backlog_count,
    unverifiedCount: expected!.unverified_count,
  };
}

// ---------------------------------------------------------------- Loading

export interface LoadedRegistry extends Registry {
  dataset: RegistryDataset;
}

const registrySchema = z.object({ brokers: z.array(z.unknown()) });

/** Reads the whole registry. Throws when it is not a registry, or when none of its entries can be used. */
export function parseRegistry(json: unknown): Registry {
  const { data } = registrySchema.safeParse(json);
  if (!data) throw new Error('The registry is not in the expected format');
  const byDomain = new Map<string, RegistryBroker>();
  for (const raw of data.brokers) {
    const broker = mapRegistryBroker(raw);
    if (broker && !byDomain.has(broker.domain)) byDomain.set(broker.domain, broker);
  }
  if (!byDomain.size) throw new Error('The registry has no usable entries');
  return { brokers: [...byDomain.values()], skippedCount: data.brokers.length - byDomain.size };
}

/**
 * Downloads the current registry and its manifest. The requests say nothing about the user. Throws a
 * `RegistryIntegrityError` when the two do not belong together, and another error when there is no registry to check.
 */
export async function fetchGitHubRegistry(fetchImpl: typeof fetch = globalThis.fetch): Promise<LoadedRegistry> {
  const download = async (url: string): Promise<unknown> => {
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`GitHub answered HTTP ${response.status}`);
    return response.json();
  };
  const [payload, manifest] = await Promise.all([download(REGISTRY_RAW_URL), download(REGISTRY_MANIFEST_URL)]);
  const registry = parseRegistry(payload);
  return { ...registry, dataset: verifyRegistry(payload, manifest) };
}

/** Tells two registries apart by what they would import. */
export const registryFingerprint = ({ brokers }: Registry): string =>
  createHash('sha256').update(JSON.stringify(brokers)).digest('hex').slice(0, 32);

/** The copy that ships with the app. Loaded on demand, because it is large. */
export async function loadBundledRegistry(): Promise<LoadedRegistry> {
  const [{ default: payload }, { default: manifest }] = await Promise.all([
    import('./data/github-registry.json'),
    import('./data/github-manifest.json'),
  ]);
  return { ...parseRegistry(payload), dataset: verifyRegistry(payload, manifest) };
}
