/**
 * Decides which fields of a web form take which basic profile detail. Works on descriptions of the fields, so that
 * the page is only ever given the values it has a field for. SSN, driver's license and date of birth are not among
 * the values, and fields that ask for them are left alone.
 */
import { US_STATE_CODES, type ProtectedProfile } from '../shared/types';

export type AutofillKey =
  | 'fullName'
  | 'firstName'
  | 'middleName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'address'
  | 'city'
  | 'country'
  | 'state'
  | 'zip'
  | 'cityState'
  /** Not a profile detail: what the user came to the opt-out page for. */
  | 'requestType';

/** In the order in which they are reported. */
export const AUTOFILL_LABELS: Record<AutofillKey, string> = {
  fullName: 'Full name',
  firstName: 'First name',
  middleName: 'Middle name',
  lastName: 'Last name',
  email: 'Email',
  phone: 'Phone',
  address: 'Address',
  city: 'City',
  country: 'Country',
  state: 'State',
  zip: 'ZIP',
  cityState: 'City & state',
  requestType: 'Request type',
};

export interface FieldOption {
  value: string;
  text: string;
}

/** A visible and editable field of the page. */
export interface FormField {
  /** `combobox` is a list that the page draws itself, which has no options until it is opened. With a `type`, it is a text field too. */
  tag: 'input' | 'textarea' | 'select' | 'combobox';
  type: string;
  autocomplete: string;
  /** `name`, `id`, label, `aria-label` and `placeholder`, in any order. */
  hints: string[];
  /** -1 when unlimited. */
  maxLength: number;
  /** What a `select` offers. */
  options?: FieldOption[];
  /** Whether an email address or something else is in it already. Unset for an empty field. */
  filled?: 'email' | 'other';
}

export interface FieldFill {
  /** Position in the list of fields. */
  index: number;
  key: AutofillKey;
  /** For a `select`, the value of the option to choose. */
  value: string;
  /** For a `combobox`, what the right option may be called. See `findOption`. */
  spellings?: string[];
  /** Whether to enter the value even if the field is not empty. */
  replaces?: boolean;
}

export interface AutofillOptions {
  /** Takes the place of the first email address of the profile. */
  emailOverride?: string;
  /** Fills in the email fields only, whether or not there is an address in them. Every other field stays as it is. */
  replaceEmail?: boolean;
}

// ---------------------------------------------------------------- Places

type StateCode = (typeof US_STATE_CODES)[number];

export const US_STATE_NAMES: Record<StateCode, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada',
  NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
  OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina',
  SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington',
  WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming', DC: 'District of Columbia', AS: 'American Samoa', GU: 'Guam',
  MP: 'Northern Mariana Islands', PR: 'Puerto Rico', VI: 'U.S. Virgin Islands',
};

/** Other names of a place, where they are in use. */
const STATE_ALIASES: Partial<Record<string, string[]>> = { DC: ['D.C.', 'Washington DC'], VI: ['Virgin Islands'] };
const COUNTRY_ALIASES: Partial<Record<string, string[]>> = {
  US: ['USA', 'United States of America', 'United States (USA)', 'United States (US)', 'U.S.', 'U.S.A.'],
  GB: ['UK', 'GBR', 'Great Britain', 'United Kingdom of Great Britain and Northern Ireland'],
  CA: ['CAN'],
  AE: ['UAE'],
  CI: ['Ivory Coast'],
  CZ: ['Czech Republic'],
  HK: ['Hong Kong'],
  KR: ['Korea, Republic of', 'Republic of Korea'],
  MM: ['Myanmar', 'Burma'],
  MO: ['Macau', 'Macao'],
  NL: ['The Netherlands'],
  RU: ['Russian Federation'],
  TR: ['Turkey'],
  VN: ['Viet Nam'],
};

/** For comparing names: "U.S.A." is "u s a", and "CA - California" is "ca california". */
const normalize = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export interface Country {
  name: string;
  /** ISO 3166-1, two letters. */
  code: string;
}

const UNITED_STATES: Country = { name: 'United States', code: 'US' };

/** Every country by its normalized names. Codes are left out, because "CA" and "DE" are states as well. */
let countriesByName: Map<string, Country> | undefined;
function findCountry(name: string): Country | undefined {
  if (!countriesByName) {
    countriesByName = new Map();
    const names = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    for (const code of letters.flatMap((a) => letters.map((b) => a + b))) {
      const known = names.of(code);
      // Skips former codes, such as DD, that stand for a current country.
      if (!known || /^(?:EU|EZ|QO|UN|X[AB]|ZZ)$/.test(code) || new Intl.Locale(`und-${code}`).region !== code) continue;
      for (const spelling of [known, ...(COUNTRY_ALIASES[code] ?? [])]) {
        countriesByName.set(normalize(spelling), { name: known, code });
      }
    }
    for (const part of ['england', 'scotland', 'wales', 'northern ireland']) {
      countriesByName.set(part, countriesByName.get('united kingdom')!);
    }
  }
  return countriesByName.get(normalize(name));
}

export interface PostalAddress {
  street: string;
  /** Empty when it cannot be told from the street. */
  city: string;
  state: string;
  zip: string;
}

const US_SUFFIX = /[\s,]+(?:USA?|U\.S\.(?:A\.?)?|United States(?: of America)?)\s*$/i;

const STATES_BY_NAME = new Map<string, StateCode>([
  ...US_STATE_CODES.flatMap((code) => [code, US_STATE_NAMES[code]].map((name) => [normalize(name), code] as const)),
  [normalize('D.C.'), 'DC'],
]);
/** Everything before the state, what separates the two, the state and the ZIP code. */
const US_ADDRESS = new RegExp(
  `^(.*?)([\\s,]+)(${[...STATES_BY_NAME.keys()].map((name) => name.replaceAll(' ', '[\\s.]+')).join('|')})\\.?(?:[\\s,]+(\\d{5}(?:-\\d{4})?))?$`,
  'is',
);

/** Splits "12 Main St, Apt 4, Oakland, CA 94607", or returns undefined for an address in another form. */
export function parseAddress(address = ''): PostalAddress | undefined {
  const [, before, separator, state, zip = ''] = US_ADDRESS.exec(address.trim().replace(US_SUFFIX, '')) ?? [];
  // Without a ZIP code or a comma, "or" and "in" are more likely words than states.
  if (!before || !state || !(zip || separator!.includes(','))) return undefined;
  const parts = before.split(',').map((part) => part.trim()).filter(Boolean);
  const city = /^\d/.test(parts.at(-1) ?? '') ? '' : (parts.pop() ?? '');
  return { street: parts.join(', '), city, state: STATES_BY_NAME.get(normalize(state))!, zip };
}

/** The country at the end of an address, or the United States for an address with a US state or a ZIP+4 code. */
export function parseCountry(address = ''): Country | undefined {
  const text = address.trim();
  if (US_SUFFIX.test(text) || parseAddress(text) || /[\s,]\d{5}-\d{4}$/.test(text)) return UNITED_STATES;
  return text.includes(',') ? findCountry(text.slice(text.lastIndexOf(',') + 1)) : undefined;
}

// ---------------------------------------------------------------- Values

/** Everything that may be filled in. SSN, driver's license and date of birth are left out on purpose. */
export interface BasicFillProfile {
  fullName?: string;
  firstName?: string;
  /** Everything between the first and the last name. */
  middleName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  /** The current address on one line. */
  address?: string;
  street?: string;
  city?: string;
  /** `CA` */
  stateCode?: string;
  /** `California` */
  stateName?: string;
  zip?: string;
  /** `United States` */
  country?: string;
  /** `US` */
  countryCode?: string;
}

/** Follows the last name, but is not one. */
const NAME_SUFFIX = /^(?:jr|sr|ii|iii|iv)\.?$/i;

export function toBasicFillProfile({ fullName, emails, phones, addresses }: ProtectedProfile, emailOverride?: string): BasicFillProfile {
  const names = fullName.trim().split(/\s+/).filter(Boolean);
  const parts = names.length > 2 && NAME_SUFFIX.test(names.at(-1)!) ? names.slice(0, -1) : names;
  const place = parseAddress(addresses[0]);
  const country = parseCountry(addresses[0]);
  return {
    fullName: names.join(' '),
    firstName: parts[0],
    middleName: parts.length > 2 ? parts.slice(1, -1).join(' ') : undefined,
    lastName: parts.length > 1 ? parts.at(-1)!.replace(/,$/, '') : undefined,
    email: emailOverride || emails[0],
    phone: phones[0],
    address: addresses[0],
    street: place?.street,
    city: place?.city,
    stateCode: place?.state,
    stateName: place && US_STATE_NAMES[place.state as StateCode],
    zip: place?.zip,
    country: country?.name,
    countryCode: country?.code,
  };
}

const valuesOf = (basic: BasicFillProfile): Partial<Record<AutofillKey, string>> => ({
  ...basic,
  state: basic.stateCode,
  cityState: basic.city && `${basic.city}, ${basic.stateCode}`,
});

/** What the option for the user's country or state may be called, best first. */
function spellingsOf(key: AutofillKey, { country, countryCode, stateCode, stateName }: BasicFillProfile): string[] {
  if (key === 'country' && country && countryCode) return [country, countryCode, ...(COUNTRY_ALIASES[countryCode] ?? [])];
  if (key === 'state' && stateCode && stateName) {
    const pairs = [`${stateCode} ${stateName}`, `${stateName} ${stateCode}`, `US ${stateCode}`];
    return [stateName, stateCode, ...pairs, ...(STATE_ALIASES[stateCode] ?? [])];
  }
  return [];
}

/** The option whose value or text is one of the spellings, whatever the case and punctuation. */
export function findOption<Option extends FieldOption>(options: Option[], spellings: string[]): Option | undefined {
  for (const spelling of spellings.map(normalize)) {
    const option = options.find(({ value, text }) => normalize(value) === spelling || normalize(text) === spelling);
    if (option) return option;
  }
  return undefined;
}

/** What to ask for in a list of request types, best first. For normalized text. */
const REQUEST_OPTIONS = [
  /\b(?:delet(?:e|ion)|eras(?:e|ure)|forgotten)\b/,
  /\bremove (?:all )?(?:of )?(?:my|me)\b/,
  /\b(?:do not|don t) (?:sell|share)\b/,
  /\bopt(?:ing)? ?out\b(?!.*\b(?:e ?mails?|newsletters?|sms|texts?|cookies?)\b)/,
];
/** The opposite, a request about an earlier request, or one for somebody else. */
const FOREIGN_REQUEST =
  /\b(?:not|don t|never|without) (?:\w+ )?(?:delet|eras|remov)|\b(?:cancel|undo|withdraw|appeal|status|behalf|agent|child|minor|someone|deceased)\b/;

/** The option that asks for deletion or, failing that, for an end to the sale of data. */
export function findRequestOption<Option extends FieldOption>(options: Option[]): Option | undefined {
  const candidates = options
    .map((option) => ({ option, text: normalize(option.text || option.value) }))
    .filter(({ text }) => !FOREIGN_REQUEST.test(text));
  for (const pattern of REQUEST_OPTIONS) {
    const match = candidates.find(({ text }) => pattern.test(text));
    if (match) return match.option;
  }
  return undefined;
}

// ---------------------------------------------------------------- Recognizing fields

const TEXT_TYPES = new Set(['', 'text', 'email', 'tel', 'search']);

/** Standard `autocomplete` tokens. They say exactly what a field is for, except as in `REFINEMENTS`. */
const AUTOCOMPLETE: Partial<Record<string, AutofillKey>> = {
  name: 'fullName',
  'given-name': 'firstName',
  'additional-name': 'middleName',
  'family-name': 'lastName',
  email: 'email',
  tel: 'phone',
  'tel-national': 'phone',
  'street-address': 'address',
  'address-line1': 'address',
  'address-level2': 'city',
  'address-level1': 'state',
  country: 'country',
  'country-name': 'country',
  'postal-code': 'zip',
};
const FOREIGN_AUTOCOMPLETE =
  /^(?:cc-|bday|tel-|address-line|new-password|current-password|one-time-code|username|organization|nickname|honorific|url|sex)/;

/** Private details, other people's details, and things that only look like a basic one. */
const FOREIGN = [
  /\bssn\b|social (?:security|insurance)|\bdriver|licen[sc]e|passport|government|\btax\b|\bdob\b|birth|\bage\b|citizen|\bissu(?:ed|ing)\b/,
  /pass ?word|pass ?code|\bpin\b|captcha|\botp\b|(?:verification|confirmation|security|access|promo|coupon|area) ?code/,
  /(?:phone|mobile|dial|dialing|calling) ?(?:country|code)/,
  /credit|\bcard\b|\bcvv\b|\bcvc\b|routing|account ?(?:number|no|id)\b|\bbank/,
  /relative|spouse|mother|father|parent|maiden|former|previous|\bother\b|alias|nick ?name|\bagent\b|authorized|attorney|emergency/,
  /user ?name|login|company|business|employer|organi[sz]ation|\bfile|domain|web ?site|\burl\b|(?:listing|profile|record) ?link|\bip\b|subject|product/,
  /\b(?:phone|email|address|name) ?(?:type|ext|extension)\b|\bext(?:ension)?\b/,
  // Part of a name in a form that no field of ours has, such as "First and middle name".
  /^(?=.*(?:first|given|last|family|full|surname)).*middle/,
  /(?:address|line|street) ?2\b|\bapt\b|apartment|\bsuite\b|\bunit\b/,
];

/** From the most to the least specific: "email address" is an email, and "address city" a city. */
const RULES: [key: AutofillKey, hint: RegExp][] = [
  ['email', /\be ?mail|email/],
  ['phone', /phone|\bmobile\b|\bcell\b|\btel\b|\bcontact (?:number|no)\b/],
  ['address', /(?:address|street).*\bcity\W.*\b(?:state\b|zip|postal)/],
  ['cityState', /\bcity\W*(?:and|or|&)?\W*state\b/],
  ['zip', /\bzip|postal(?! ?address)|post ?code/],
  ['city', /\bcity\b|\btown\b/],
  // "State (if in the US)" and "Country or state" are about the state, but "Country/Region" is about the country.
  ['country', /^(?!.*\b(?:state|province)\b).*\b(?:country|nation)\b/],
  ['state', /\bstate\b|\bprovince\b|\bregion\b/],
  ['middleName', /\bmiddle|\bm ?name\b/],
  ['firstName', /first ?name|\bf ?name\b|given ?name|\bforename\b|^first$/],
  ['lastName', /last ?name|\bl ?name\b|family ?name|\bsurname\b|^last$/],
  ['fullName', /full ?name|\bname\b/],
  ['address', /address|street|\baddr\b|^line ?1$/],
  ['country', /^residence$/],
];

/**
 * Some form builders, such as Wix, put the token for the whole on the fields for its parts: "City" and "Zip Code" are
 * `street-address` as well. These are the parts that the wording may turn such a token into.
 */
const REFINEMENTS: Partial<Record<AutofillKey, ReadonlySet<AutofillKey>>> = {
  address: new Set<AutofillKey>([
    'city', 'zip', 'state', 'country', 'cityState', 'email', 'phone', 'firstName', 'middleName', 'lastName',
  ]),
  fullName: new Set<AutofillKey>(['firstName', 'middleName', 'lastName']),
};

/** A list of the kinds of privacy request. "Subject" counts here only, as elsewhere it is the title of a message. */
const REQUEST_TYPE = /\brequests?\b|\b(?:request|inquiry|enquiry) ?type\b|\btype of (?:inquiry|enquiry)\b|\bsubject\b|\brights?\b/;
const PLACE = /\b(?:country|nation|state|province|region|residence)\b/;

/** "billingAddress_1" becomes "billing address 1". */
const toWords = (hint: string): string =>
  hint
    .replace(/([a-z])([A-Z\d])/g, '$1 $2')
    .replace(/[_\-.[\]:*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

const keyOf = (phrases: string[]): AutofillKey | undefined =>
  RULES.find(([, pattern]) => phrases.some((phrase) => pattern.test(phrase)))?.[0];

/** The part of an address or a name that the wording asks for, where the token stands for the whole. */
function refine(key: AutofillKey, phrases: string[]): AutofillKey {
  const part = keyOf(phrases);
  if (!part || !REFINEMENTS[key]?.has(part)) return key;
  // "Address" with the placeholder "Street, ZIP" and "First and last name" do ask for the whole.
  if (phrases.some((phrase) => keyOf([phrase]) === key)) return key;
  if (key === 'fullName' && phrases.some((phrase) => /\b(?:first|given)/.test(phrase) && /\b(?:last|family|surname)/.test(phrase))) return key;
  return part;
}

/** The detail a field asks for, or undefined when that is unclear, private or not ours to fill in. */
export function classifyField({ tag, type, autocomplete, hints }: FormField): AutofillKey | undefined {
  const token = autocomplete.trim().toLowerCase().split(/\s+/).at(-1)!;
  const phrases = hints.map(toWords).filter(Boolean);
  const matches = (pattern: RegExp) => phrases.some((phrase) => pattern.test(phrase));
  if (tag === 'select' && !AUTOCOMPLETE[token] && matches(REQUEST_TYPE) && !matches(PLACE)) {
    const others = phrases.map((phrase) => phrase.replace(/\bsubject\b/g, ''));
    return FOREIGN.some((pattern) => others.some((phrase) => pattern.test(phrase))) ? undefined : 'requestType';
  }
  if (FOREIGN.some(matches)) return undefined;
  if (!TEXT_TYPES.has(type)) return undefined;
  const isList = tag === 'select' || tag === 'combobox';
  // Typed in, a country code could be "US" as well as "+1", and a residence could be an address.
  if (!isList && matches(/country ?code|^residence$/)) return undefined;

  let key = AUTOCOMPLETE[token];
  if (!key && FOREIGN_AUTOCOMPLETE.test(token)) return undefined;
  if (type === 'email') key = 'email';
  if (type === 'tel') key ??= 'phone';
  key = key ? refine(key, phrases) : keyOf(phrases);

  // A large text box is for a message, unless it says that it is for the address.
  if (tag === 'textarea') return key === 'address' ? key : undefined;
  if (isList && !type) return key === 'country' || key === 'state' ? key : undefined;
  return key;
}

/** A shorter form of the value where the field has no room for all of it, or undefined if there is none. */
function fit(key: AutofillKey, value: string, maxLength: number): string | undefined {
  if (maxLength < 0 || value.length <= maxLength) return value;
  let shorter = value;
  if (key === 'phone') shorter = value.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  if (key === 'zip') shorter = value.slice(0, 5);
  if (key === 'middleName') shorter = value.slice(0, 1);
  return shorter.length <= maxLength ? shorter : undefined;
}

/** A text field for the user's email address that is empty, or has an address in it and not some other text. */
const isReplaceableEmail = (field: FormField): boolean =>
  field.tag === 'input' && classifyField(field) === 'email' && (field.filled !== 'other' || field.type === 'email');

/** What to enter where, using only the basic details in the profile. */
export function planAutofill(
  fields: FormField[],
  profile: ProtectedProfile,
  { emailOverride, replaceEmail = false }: AutofillOptions = {},
): FieldFill[] {
  const basic = toBasicFillProfile(profile, emailOverride);
  if (replaceEmail) {
    return fields.flatMap((field, index): FieldFill[] => {
      const value = isReplaceableEmail(field) && basic.email && fit('email', basic.email, field.maxLength);
      return value ? [{ index, key: 'email', value, replaces: true }] : [];
    });
  }
  const values = valuesOf(basic);
  const keys = fields.map(classifyField);
  // Next to a field for the city, the address field is for the street alone.
  if (basic.street && (keys.includes('city') || keys.includes('zip'))) values.address = basic.street;

  return fields.flatMap(({ tag, hints, maxLength, options = [], filled }, index): FieldFill[] => {
    if (filled) return [];
    const key = keys[index];
    if (key === 'requestType') {
      const option = findRequestOption(options);
      return option ? [{ index, key, value: option.value }] : [];
    }
    if (!key || !values[key]) return [];
    const spellings = spellingsOf(key, basic);
    if (tag === 'combobox' && spellings.length) return [{ index, key, value: spellings[0]!, spellings }];
    if (tag === 'select') {
      const option = findOption(options, spellings);
      return option ? [{ index, key, value: option.value }] : [];
    }
    const isInitial = key === 'middleName' && hints.some((hint) => /\bmiddle ?initial\b/.test(toWords(hint)));
    const value =
      fit(key, values[key], isInitial ? 1 : maxLength) ?? (key === 'country' ? fit(key, basic.countryCode!, maxLength) : undefined);
    return value ? [{ index, key, value }] : [];
  });
}

// ---------------------------------------------------------------- Filling in

/** The form on the page. */
export interface AutofillForm {
  /** The fields that are empty at the moment or, with `includeFilled`, all of them. */
  read(includeFilled?: boolean): Promise<FormField[]>;
  /** Fills in fields of the last `read()`, and returns the positions of those that took their value. */
  fill(fills: FieldFill[]): Promise<number[]>;
  wait(ms: number): Promise<void>;
}

export interface AutofillResult {
  filledCount: number;
  /** Names of the details that were filled in. */
  fields: string[];
}

/** For the page to update its list of states after a country was chosen, and once more if it has to load it. */
const COUNTRY_SETTLE_MS = 150;
const STATE_RETRY_MS = 600;

/** Fills in the country before the rest, because many forms offer a list of states only after that. */
export async function fillBasicInfo(
  form: AutofillForm,
  profile: ProtectedProfile,
  options: AutofillOptions = {},
): Promise<AutofillResult> {
  if (options.replaceEmail) {
    const fills = planAutofill(await form.read(true), profile, options);
    const { length: filledCount } = fills.length ? await form.fill(fills) : [];
    return { filledCount, fields: filledCount ? [AUTOFILL_LABELS.email] : [] };
  }

  const filled: AutofillKey[] = [];
  const fillWhere = async (isIncluded: (key: AutofillKey) => boolean): Promise<void> => {
    const fills = planAutofill(await form.read(), profile, options).filter(({ key }) => isIncluded(key));
    if (!fills.length) return;
    const done = await form.fill(fills);
    filled.push(...fills.filter(({ index }) => done.includes(index)).map(({ key }) => key));
  };

  await fillWhere((key) => key === 'country');
  const isCountrySet = filled.length > 0;
  if (isCountrySet) await form.wait(COUNTRY_SETTLE_MS);
  await fillWhere((key) => key !== 'country');
  const isStateDue = async () =>
    !filled.includes('state') || (await form.read()).some((field) => classifyField(field) === 'state');
  if (isCountrySet && (await isStateDue())) {
    await form.wait(STATE_RETRY_MS);
    await fillWhere((key) => key === 'state');
  }
  const keys = Object.keys(AUTOFILL_LABELS) as AutofillKey[];
  return { filledCount: filled.length, fields: keys.filter((key) => filled.includes(key)).map((key) => AUTOFILL_LABELS[key]) };
}
