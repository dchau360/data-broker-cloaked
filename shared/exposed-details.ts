/** The checklist of what a broker's listing shows: what can be ticked, what already is, and what is saved. */
import type { DataBroker, ProtectedProfile } from './types';

const CHECKLIST_PROFILE_KEYS = [
  'fullName',
  'formerNames',
  'dob',
  'emails',
  'phones',
  'addresses',
  'relatives',
  'employers',
] as const;

/** The part of the profile that the checklist needs. Never has SSN or driver's license digits. */
export type ChecklistProfile = Pick<ProtectedProfile, (typeof CHECKLIST_PROFILE_KEYS)[number]>;

export const toChecklistProfile = (profile: ProtectedProfile): ChecklistProfile =>
  Object.fromEntries(CHECKLIST_PROFILE_KEYS.map((key) => [key, profile[key]])) as unknown as ChecklistProfile;

export type ExposedListing = Pick<DataBroker, 'exposedFields' | 'exposedDataPreview'>;

/** What the user saw on a listing, as `recordManualCheck` takes it. */
export interface ExposedDetails {
  matchedFields: string[];
  matchedPreview: Record<string, string>;
}

/** Between the values of one field, such as two email addresses. */
const VALUE_SEPARATOR = ' · ';
/** The value of a field that was seen without saying what it showed. */
const LISTED = 'Listed';

/** The separate values in a field's preview. */
export const previewValues = (preview = ''): string[] => preview.split(VALUE_SEPARATOR).filter(Boolean);

export interface ChecklistItem {
  id: string;
  /** The key in `exposedFields` and `exposedDataPreview`. Several items can share one. */
  field: string;
  label: string;
  value: string;
}

export interface Checklist {
  /** Details from the profile, one item per value. */
  profileItems: ChecklistItem[];
  /** Other common kinds of data, and whatever else is already on record for the broker. */
  otherItems: ChecklistItem[];
  /** The items that are already on record. */
  checkedIds: string[];
}

const COMMON_LISTINGS: { field: string; label: string }[] = [
  { field: 'Date of Birth', label: 'Age / DOB' },
  { field: 'Relatives', label: 'Relatives' },
  { field: 'Property Records', label: 'Property Records' },
  { field: 'Court Records', label: 'Court Records' },
  { field: 'Employer', label: 'Employer / Job' },
  { field: 'Social Profiles', label: 'Social Profiles' },
  { field: 'Income Estimate', label: 'Income Estimate' },
];

/** Fields with one item per value. The others have a single item, whatever their value. */
const FIELDS_BY_VALUE = new Set(['Full Name', 'Former Names', 'Email Address', 'Phone Number', 'Current Address', 'Past Addresses']);

const toItem = (field: string, label: string, value: string): ChecklistItem => ({ id: `${field}\n${value}`, field, label, value });

function profileItemsOf(profile: ChecklistProfile): ChecklistItem[] {
  const [currentAddress = '', ...pastAddresses] = profile.addresses;
  const items = [
    toItem('Full Name', 'Full Name', profile.fullName),
    ...profile.formerNames.map((name) => toItem('Former Names', 'Former Name', name)),
    ...profile.emails.map((email) => toItem('Email Address', 'Email Address', email)),
    ...profile.phones.map((phone) => toItem('Phone Number', 'Phone Number', phone)),
    toItem('Current Address', 'Current Address', currentAddress),
    ...pastAddresses.map((address) => toItem('Past Addresses', 'Previous Address', address)),
    toItem('Date of Birth', 'Date of Birth', profile.dob),
    toItem('Relatives', 'Relatives', profile.relatives.join(', ')),
    toItem('Employer', 'Employers', profile.employers.join(', ')),
  ].filter(({ value }) => value.trim());
  return [...new Map(items.map((item) => [item.id, item])).values()];
}

/** True if a stored value is this one. Scans store values partly masked, such as `a•••••@example.com`. */
function isShownAs(value: string, stored: string): boolean {
  if (!stored.includes('•')) return value.toLowerCase() === stored.toLowerCase();
  const pattern = stored
    .split(/•+/)
    .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('.+');
  return new RegExp(`^${pattern}$`, 'i').test(value);
}

/** Nothing on record is left out, so that saving an unchanged checklist loses nothing. */
export function buildChecklist(profile: ChecklistProfile, { exposedFields, exposedDataPreview }: ExposedListing): Checklist {
  const profileItems = profileItemsOf(profile);
  const otherItems = COMMON_LISTINGS.filter(({ field }) => !profileItems.some((item) => item.field === field)).map(
    ({ field, label }) => toItem(field, label, exposedDataPreview[field] ?? LISTED),
  );
  const checked = new Set<string>();

  const addOther = (field: string, value: string) => {
    const item = toItem(field, value === LISTED || !FIELDS_BY_VALUE.has(field) ? field : `${field}: ${value}`, value);
    if (!checked.has(item.id)) otherItems.push(item);
    checked.add(item.id);
  };

  for (const field of new Set([...exposedFields, ...Object.keys(exposedDataPreview)])) {
    const preview = exposedDataPreview[field] || LISTED;
    if (!FIELDS_BY_VALUE.has(field)) {
      const item = [...profileItems, ...otherItems].find((candidate) => candidate.field === field);
      if (item) checked.add(item.id);
      else addOther(field, preview);
      continue;
    }
    // Scans report a former name as the full name.
    const candidates = profileItems.filter(
      (item) => item.field === field || (field === 'Full Name' && item.field === 'Former Names'),
    );
    const own = candidates.filter((item) => item.field === field);
    for (const value of previewValues(preview)) {
      const match =
        value === LISTED && own.length === 1
          ? own[0]
          : candidates.find((item) => !checked.has(item.id) && isShownAs(item.value, value));
      if (match) checked.add(match.id);
      else addOther(field, value);
    }
  }
  return { profileItems, otherItems, checkedIds: [...checked] };
}

/** The ticked items by field, with the values of one field joined. */
export function toExposedDetails({ profileItems, otherItems }: Checklist, checkedIds: ReadonlySet<string>): ExposedDetails {
  const values = new Map<string, string[]>();
  for (const { id, field, value } of [...profileItems, ...otherItems]) {
    if (checkedIds.has(id)) values.set(field, [...(values.get(field) ?? []), value]);
  }
  return {
    matchedFields: [...values.keys()],
    matchedPreview: Object.fromEntries([...values].map(([field, list]) => [field, list.join(VALUE_SEPARATOR)])),
  };
}
