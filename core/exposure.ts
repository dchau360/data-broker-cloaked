import type { BrokerCategory, DataBroker, LookupKind, ProtectedProfile, RiskLevel } from '../shared/types';

/** What each kind of broker typically publishes, most common first. */
export const TYPICAL_FIELDS: Record<BrokerCategory, string[]> = {
  people_search: ['Full Name', 'Current Address', 'Phone Number', 'Relatives', 'Date of Birth', 'Past Addresses', 'Email Address'],
  background_check: ['Full Name', 'Date of Birth', 'Past Addresses', 'Relatives', 'Court Records', 'Phone Number', 'Email Address'],
  marketing_adtech: ['Email Address', 'Purchase Interests', 'Income Estimate', 'Device IDs', 'Current Address'],
  financial_credit: ['Full Name', 'Current Address', 'Date of Birth', 'Income Estimate', 'Past Addresses'],
  public_records: ['Full Name', 'Current Address', 'Property Records', 'Voter Registration', 'Relatives'],
  b2b_leadgen: ['Full Name', 'Email Address', 'Employer', 'Phone Number', 'Social Profiles'],
};
const FIELD_LIMITS: Record<RiskLevel, number> = { high: 7, medium: 5, low: 3 };

/** Listing fields that show a broker can be searched by each kind of identifier. */
const LOOKUP_FIELDS: Record<LookupKind, string[]> = {
  phone: ['Phone Number'],
  email: ['Email Address'],
  name: ['Full Name'],
  address: ['Current Address', 'Past Addresses', 'Property Records'],
};

/** True when a broker of this kind indexes the identifier. */
export const indexesIdentifier = (
  { category, exposedFields }: Pick<DataBroker, 'category' | 'exposedFields'>,
  kind: LookupKind,
): boolean =>
  LOOKUP_FIELDS[kind].some((field) => TYPICAL_FIELDS[category].includes(field) || exposedFields.includes(field));

/** The identifier that says best whose profile this is, or undefined for an empty one. */
export function primaryIdentifier(profile: ProtectedProfile): { kind: LookupKind; value: string } | undefined {
  const candidates: [LookupKind, string | undefined][] = [
    ['name', profile.fullName],
    ['email', profile.emails[0]],
    ['phone', profile.phones[0]],
    ['address', profile.addresses[0]],
  ];
  const found = candidates.find(([, value]) => value);
  return found && { kind: found[0], value: found[1]! };
}

export const maskAddress = (address = '') => address.replace(/^(\S+)\s+[^,]+/, '$1 •••••');
export const maskPhone = (phone = '') => phone.replace(/\d{2}(?=\d{2}$)/, '••');
export const maskEmail = (email = '') => email.replace(/^(.)[^@]*/, '$1•••••');
export const maskEmployer = (employer: string) => `${employer.slice(0, 2)}•••••`;

/** Fields taken from the profile. The result is empty when the user has not entered that detail. */
const PROFILE_FIELDS: Record<string, (profile: ProtectedProfile) => string> = {
  'Full Name': (p) => p.fullName,
  'Current Address': (p) => maskAddress(p.addresses[0]),
  'Past Addresses': (p) => p.addresses.slice(1).map(maskAddress).join(' · '),
  'Phone Number': (p) => maskPhone(p.phones[0]),
  'Email Address': (p) => maskEmail(p.emails[0]),
  'Date of Birth': (p) => p.dob && `${p.dob.slice(0, 4)}-••-••`,
  Relatives: (p) => p.relatives.map((r) => r.split(/[ (]/)[0]).join(', '),
  Employer: (p) => p.employers.map(maskEmployer).join(', '),
};

const always = () => true;
const hasAddress = (p: ProtectedProfile) => p.addresses.length > 0;
const hasName = (p: ProtectedProfile) => p.fullName !== '';

/** Fields a broker infers about a person it has matched, and what it needs to know to infer them. */
const INFERRED_FIELDS: Record<string, { preview: string; isRelevant(profile: ProtectedProfile): boolean }> = {
  'Court Records': { preview: 'Name-matched records offered for sale', isRelevant: hasName },
  'Purchase Interests': { preview: 'Home improvement, travel, electronics', isRelevant: always },
  'Income Estimate': { preview: 'Household income bracket', isRelevant: always },
  'Device IDs': { preview: 'Mobile advertising ID linked to household', isRelevant: always },
  'Property Records': { preview: 'Ownership and assessed value', isRelevant: hasAddress },
  'Voter Registration': { preview: 'Registration status and precinct', isRelevant: hasAddress },
  'Social Profiles': { preview: 'LinkedIn and other linked profiles', isRelevant: hasName },
};

/** The masked value of a field, or undefined when the profile gives a broker nothing to show for it. */
function previewField(field: string, profile: ProtectedProfile): string | undefined {
  const fromProfile = PROFILE_FIELDS[field];
  if (fromProfile) return fromProfile(profile) || undefined;
  const inferred = INFERRED_FIELDS[field];
  if (inferred) return inferred.isRelevant(profile) ? inferred.preview : undefined;
  return 'Listed';
}

/** Masked previews of the fields that the profile has a value for. */
export function previewExposure(fields: string[], profile: ProtectedProfile): Record<string, string> {
  return Object.fromEntries(
    fields.flatMap((field) => {
      const preview = previewField(field, profile);
      return preview === undefined ? [] : [[field, preview]];
    }),
  );
}

/** What a listing on this kind of broker typically shows, given what the user has entered. An assumption, not a finding. */
export function exposedFieldsFor(
  { category, riskLevel }: Pick<DataBroker, 'category' | 'riskLevel'>,
  profile: ProtectedProfile,
): string[] {
  return TYPICAL_FIELDS[category]
    .filter((field) => previewField(field, profile) !== undefined)
    .slice(0, FIELD_LIMITS[riskLevel]);
}

/**
 * Brings the previews in step with the profile, and drops fields that it no longer backs. Fields the user reported
 * for a custom broker are kept as they are.
 */
export function refreshListing(broker: DataBroker, profile: ProtectedProfile): void {
  if (!broker.isCustom) {
    broker.exposedFields = broker.exposedFields.filter((field) => previewField(field, profile) !== undefined);
  }
  broker.exposedDataPreview = previewExposure(broker.exposedFields, profile);
}

/** Sensitive proof a broker may ask for. `shownAs` matches a listed field that already reveals it. */
const SENSITIVE_PROOF: { asks: RegExp; shownAs?: RegExp }[] = [
  { asks: /\bssn\b|social security/i, shownAs: /\bssn\b|social security/i },
  { asks: /government|photo id|passport|licen[sc]e/i, shownAs: /government|passport|licen[sc]e/i },
  { asks: /date of birth|\bdob\b/i, shownAs: /date of birth|\bdob\b/i },
  // A listed phone number does not prove that you answer it.
  { asks: /verification (call|sms|text|code)|phone verification/i },
  { asks: /signed|authorization|notari[sz]ed/i },
  { asks: /proof of (address|identity)|utility bill/i },
];

/** True when any required item is sensitive proof, whatever the listing shows. */
export const asksForSensitiveInfo = (requiredInfo: string[]): boolean => asksMoreThanExposed(requiredInfo, []);

/** True when the broker asks for sensitive proof that the listing does not already show. */
export function asksMoreThanExposed(requiredInfo: string[], exposedFields: string[]): boolean {
  return requiredInfo.some((item) =>
    SENSITIVE_PROOF.some(
      ({ asks, shownAs }) => asks.test(item) && !(shownAs && exposedFields.some((field) => shownAs.test(field))),
    ),
  );
}
