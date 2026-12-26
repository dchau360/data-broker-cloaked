import { describe, expect, it } from 'vitest';
import {
  type AutofillForm,
  type FormField,
  US_STATE_NAMES,
  classifyField,
  fillBasicInfo,
  parseAddress,
  parseCountry,
  planAutofill,
  toBasicFillProfile,
} from '../core/autofill';
import { type ProtectedProfile, US_STATE_CODES } from '../shared/types';

const PROFILE: ProtectedProfile = {
  id: 'primary',
  isConfigured: true,
  isDemo: false,
  fullName: 'Sam J. Rivera',
  formerNames: ['Sam Ortega'],
  dob: '1988-04-12',
  addresses: ['12 Main St, Apt 4, Oakland, CA 94607', '9 Elm Rd, Portland, OR 97209'],
  phones: ['+1 (510) 555-0137'],
  emails: ['sam@example.com', 'other@example.com'],
  relatives: ['Ana Rivera'],
  employers: ['Acme'],
  ssnLast4: '6789',
  driversLicenseState: 'CA',
  driversLicenseLast4: 'X123',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const field = (hint: string, extra: Partial<FormField> = {}): FormField => ({
  tag: 'input',
  type: 'text',
  autocomplete: '',
  hints: [hint],
  maxLength: -1,
  ...extra,
});
const plan = (...fields: FormField[]) =>
  Object.fromEntries(planAutofill(fields, PROFILE).map(({ index, value }) => [fields[index]!.hints[0], value]));

/** A list. Each option is its text, or its value and its text. */
const list = (hint: string, options: (string | [value: string, text: string])[] = []): FormField =>
  field(hint, {
    tag: 'select',
    type: '',
    options: options.map((option) => (typeof option === 'string' ? { value: option, text: option } : { value: option[0], text: option[1] })),
  });
const at = (address: string): ProtectedProfile => ({ ...PROFILE, addresses: [address] });

describe('classifyField', () => {
  it.each([
    ['first_name', 'firstName'],
    ['fname', 'firstName'],
    ['lastName', 'lastName'],
    ['Surname', 'lastName'],
    ['full_name', 'fullName'],
    ['name', 'fullName'],
    ['Your name *', 'fullName'],
    ['email', 'email'],
    ['EmailAddress', 'email'],
    ['Email (we will send a confirmation link)', 'email'],
    ['phone', 'phone'],
    ['mobile_number', 'phone'],
    ['tel', 'phone'],
    ['address1', 'address'],
    ['Mailing address', 'address'],
    ['Street, City, State', 'address'],
    ['streetAddress', 'address'],
    ['address_city', 'city'],
    ['City, State or ZIP', 'cityState'],
    ['billing-state', 'state'],
    ['zipcode', 'zip'],
    ['Postal code', 'zip'],
    ['country', 'country'],
    ['residence_country', 'country'],
    ['countryOfResidence', 'country'],
    ['Country/Region', 'country'],
    ['nation', 'country'],
    ['Residence - Country *', 'country'],
    ['Residence - State', 'state'],
    ['State of Residence', 'state'],
    ['residence_state', 'state'],
    ['state_code', 'state'],
    ['us_state', 'state'],
    ['State (if your country is the US)', 'state'],
    ['State / Province / Region', 'state'],
    ['region', 'state'],
    ['given_name', 'firstName'],
    ['family_name', 'lastName'],
    ['lname', 'lastName'],
    ['middle_name', 'middleName'],
    ['Middle', 'middleName'],
    ['Middle initial', 'middleName'],
    ['mname', 'middleName'],
    ['confirm_email', 'email'],
    ['verify_email', 'email'],
    ['reenter_email', 'email'],
    ['Re-enter your e-mail', 'email'],
    ['email_confirm', 'email'],
    ['email2', 'email'],
    ['cell', 'phone'],
    ['Telephone', 'phone'],
    ['phone_number', 'phone'],
    ['Contact number', 'phone'],
    ['address_line_1', 'address'],
    ['street_address', 'address'],
    ['Postal address', 'address'],
    ['postal', 'zip'],
    ['postal_code', 'zip'],
  ])('reads "%s" as %s', (hint, key) => {
    expect(classifyField(field(hint))).toBe(key);
  });

  it.each([
    'ssn',
    'Last 4 of your Social Security number',
    'date_of_birth',
    'birthDate',
    'DOB',
    'age',
    'drivers_license',
    'driverLicenseState',
    'Name on passport',
    'card_name',
    'username',
    'password',
    'company_name',
    'relative_name',
    'First and middle name',
    'Full name (first, middle, last)',
    "Mother's middle name",
    'maidenName',
    'address2',
    'address_line_2',
    'phone_type',
    'verification_code',
    'captcha',
    'Listing URL',
    'message',
    'q',
    'country_code',
    'residence',
    'phone_country',
    'Country of birth',
    'Country of citizenship',
    'State that issued your ID',
  ])('leaves "%s" alone', (hint) => {
    expect(classifyField(field(hint))).toBeUndefined();
  });

  it('follows autocomplete and type before the wording, but never into private fields', () => {
    expect(classifyField(field('x1', { autocomplete: 'section-a shipping given-name' }))).toBe('firstName');
    expect(classifyField(field('x1', { type: 'email' }))).toBe('email');
    expect(classifyField(field('x1', { type: 'tel' }))).toBe('phone');
    expect(classifyField(field('name', { autocomplete: 'cc-name' }))).toBeUndefined();
    expect(classifyField(field('x1', { autocomplete: 'bday' }))).toBeUndefined();
    expect(classifyField(field('ssn', { type: 'tel' }))).toBeUndefined();
    expect(classifyField(field('email', { type: 'password' }))).toBeUndefined();
    expect(classifyField(field('name', { type: 'checkbox' }))).toBeUndefined();
  });

  it('follows the wording to a part of the address or name that autocomplete gives as a whole', () => {
    const read = (autocomplete: string, ...hints: string[]) => classifyField(field('', { autocomplete, hints }));
    for (const token of ['street-address', 'address-line1']) {
      expect(read(token, 'City')).toBe('city');
      expect(read(token, 'address_zip', 'Zip Code')).toBe('zip');
      expect(read(token, 'State')).toBe('state');
      expect(read(token, 'Country')).toBe('country');
      expect(read(token, 'City, State')).toBe('cityState');
      expect(read(token, 'Phone')).toBe('phone');
      expect(read(token, 'x1')).toBe('address');
      expect(read(token, 'Street name')).toBe('address');
      expect(read(token, 'Address', 'Street, ZIP code')).toBe('address');
      expect(read(token, 'Address with city and ZIP')).toBe('address');
      expect(read(token, 'Address 2', 'Enter Apt/Unit/#')).toBeUndefined();
      expect(read(token, 'City of birth')).toBeUndefined();
    }
    expect(read('name', 'First name')).toBe('firstName');
    expect(read('name', 'Last name')).toBe('lastName');
    expect(read('name', 'First and last name')).toBe('fullName');
    expect(read('name', 'Name', 'Last name first')).toBe('fullName');
    expect(classifyField(field('City', { type: 'email', autocomplete: 'street-address' }))).toBe('email');
    expect(classifyField(field('Name', { type: 'tel' }))).toBe('phone');
  });

  it('knows country codes and residence in lists, where the options settle what they mean', () => {
    for (const hint of ['country_code', 'country-select', 'residence']) expect(classifyField(list(hint))).toBe('country');
    expect(classifyField(list('phone_country_code'))).toBeUndefined();
    expect(classifyField(field('x1', { autocomplete: 'country-name' }))).toBe('country');
    expect(classifyField(field('x1', { autocomplete: 'country', tag: 'combobox', type: '' }))).toBe('country');
    expect(classifyField(field('Email', { tag: 'combobox', type: '' }))).toBeUndefined();
    expect(classifyField(field('Email', { tag: 'combobox' }))).toBe('email');
  });

  it('fills only addresses into text areas and only countries and states into lists', () => {
    expect(classifyField(field('address', { tag: 'textarea', type: '' }))).toBe('address');
    expect(classifyField(field('your name and request', { tag: 'textarea', type: '' }))).toBeUndefined();
    expect(classifyField(field('state', { tag: 'select', type: '' }))).toBe('state');
    expect(classifyField(field('city', { tag: 'select', type: '' }))).toBeUndefined();
  });
});

describe('planAutofill', () => {
  it('splits the name and the current address over their fields', () => {
    expect(plan(...['first_name', 'last_name', 'email', 'phone', 'address', 'city', 'state', 'zip'].map((h) => field(h)))).toEqual({
      first_name: 'Sam',
      last_name: 'Rivera',
      email: 'sam@example.com',
      phone: '+1 (510) 555-0137',
      address: '12 Main St, Apt 4',
      city: 'Oakland',
      state: 'CA',
      zip: '94607',
    });
  });

  it('uses the whole address where there is only one field for it', () => {
    expect(plan(field('address'), field('City, State'))).toEqual({
      address: PROFILE.addresses[0],
      'City, State': 'Oakland, CA',
    });
  });

  it('shortens a phone number to fit, and leaves fields that are too short', () => {
    expect(plan(field('phone', { maxLength: 10 }), field('email', { maxLength: 5 }))).toEqual({ phone: '5105550137' });
  });

  it('never plans a private or secondary detail', () => {
    const everything = ['name', 'email', 'phone', 'address', 'ssn', 'dob', 'license', 'relatives', 'employer'];
    const values = JSON.stringify(plan(...everything.map((hint) => field(hint))));
    for (const secret of ['6789', 'X123', '1988', 'Ana', 'Acme', 'Ortega', 'other@', 'Elm']) {
      expect(values).not.toContain(secret);
    }
  });

  it('leaves out what the profile does not have', () => {
    const profile = { ...PROFILE, fullName: 'Sam', emails: [], addresses: ['Somewhere'] };
    const fields = ['first_name', 'last_name', 'email', 'city'].map((hint) => field(hint));
    expect(planAutofill(fields, profile)).toEqual([{ index: 0, key: 'firstName', value: 'Sam' }]);
  });
});

describe('repeated and split fields', () => {
  it('enters the same email again to confirm it, but never into a password field', () => {
    const hints = ['email', 'confirm_email', 'verify_email', 'reenter_email', 'email_confirm', 'email2'];
    expect(plan(...hints.map((hint) => field(hint)))).toEqual(Object.fromEntries(hints.map((hint) => [hint, 'sam@example.com'])));
    expect(plan(field('confirm_email', { type: 'password' }), field('email_confirm', { type: 'checkbox' }))).toEqual({});
  });

  it('fills in the middle name, or its first letter where only that is asked for or fits', () => {
    const named = (fullName: string, ...fields: FormField[]) =>
      planAutofill(fields, { ...PROFILE, fullName }).map(({ value }) => value);
    const parts = ['first_name', 'middle_name', 'last_name'].map((hint) => field(hint));
    expect(named('Sam J. Rivera', ...parts)).toEqual(['Sam', 'J.', 'Rivera']);
    expect(named('Mary Ann Lee Smith', ...parts)).toEqual(['Mary', 'Ann Lee', 'Smith']);
    expect(named('Sam Rivera', ...parts)).toEqual(['Sam', 'Rivera']);
    expect(named('Sam Rivera, Jr.', ...parts)).toEqual(['Sam', 'Rivera']);
    expect(named('Sam James Rivera III', ...parts)).toEqual(['Sam', 'James', 'Rivera']);
    expect(named('Sam James Rivera', field('Middle initial'), field('middle', { maxLength: 1 }))).toEqual(['J', 'J']);
    expect(named('Sam James Rivera', field('x1', { autocomplete: 'additional-name' }))).toEqual(['James']);
  });

  it('knows address line 1 and the postal code by their other names', () => {
    for (const line of ['address1', 'address_line_1', 'addressLine1', 'street_address']) {
      expect(plan(field(line), field('address_line_2'), field('postal_code'))).toEqual({
        [line]: '12 Main St, Apt 4',
        postal_code: '94607',
      });
    }
  });
});

describe('Wix forms', () => {
  // https://www.achcoop.com/do-not-sell-my-personal-info
  it('fills in each part of the address where all of them are marked as the street address', () => {
    const wix = (label: string, autocomplete: string, placeholder: string) =>
      field(label, { autocomplete, hints: [label, 'form-field-input-57b8968e-f5e4-4f12-09e3-db9f625a7a15-comp-mhuo5c7k-', placeholder, label] });
    const fields = [
      wix('First name', 'given-name', 'Enter your first name'),
      wix('Last name', 'family-name', 'Enter your last name'),
      wix('Address 1', 'street-address', 'Enter your address'),
      wix('Address 2', 'street-address', 'Enter Apt/Unit/#'),
      wix('City', 'street-address', 'Enter your city'),
      wix('Zip Code', 'street-address', 'Enter your zip code'),
    ];
    expect(planAutofill(fields, at('1482 Alder Street, Oakland, CA 94607'))).toEqual([
      { index: 0, key: 'firstName', value: 'Sam' },
      { index: 1, key: 'lastName', value: 'Rivera' },
      { index: 2, key: 'address', value: '1482 Alder Street' },
      { index: 4, key: 'city', value: 'Oakland' },
      { index: 5, key: 'zip', value: '94607' },
    ]);
  });
});

describe('request type lists', () => {
  const NONE: [string, string] = ['', 'Select…'];
  const ACCESS: [string, string] = ['access', 'Access my data'];
  const chosen = (hint: string, options: (string | [string, string])[]) =>
    planAutofill([list(hint, [NONE, ...options])], PROFILE).map(({ value }) => value)[0];

  it.each(['request', 'request_type', 'requestType', 'requesttype', 'inquiry_type', 'subject', 'Which right do you want to exercise?'])(
    'chooses deletion in "%s"',
    (hint) => {
      expect(chosen(hint, [ACCESS, ['dns', 'Do Not Sell My Info'], ['del', 'Delete / Erase my data']])).toBe('del');
    },
  );

  it.each<[string, (string | [string, string])[], string | undefined]>([
    ['erasure', ['Access', 'Right to Erasure'], 'Right to Erasure'],
    ['removal', ['Do Not Sell', 'Remove my information'], 'Remove my information'],
    ['do not sell without deletion', ['Opt-out', ['2', 'Do Not Sell or Share']], '2'],
    ['opt-out as a last resort', ['Access', 'Opt-Out'], 'Opt-Out'],
    ['nothing without a fitting option', ['Access', 'Correct', 'Sales question', 'Other'], undefined],
    ['nothing for newsletters', ['Opt out of emails'], undefined],
    ['no opposite or follow-up', ['Do not delete my data', 'Cancel a deletion request', 'Status of my deletion request'], undefined],
    ['no request for others', ['Delete on behalf of someone else', 'Delete my data'], 'Delete my data'],
  ])('finds %s', (_name, options, value) => {
    expect(chosen('Request type', options)).toBe(value);
  });

  it('chooses only in lists that are clearly about the request', () => {
    const options = [ACCESS, 'Delete'];
    for (const hint of ['action', 'reason', 'account', 'State', 'ssn_request', 'Are you the subject or an authorized agent?']) {
      expect(chosen(hint, options)).toBeUndefined();
    }
    for (const tag of ['input', 'textarea', 'combobox'] as const) {
      expect(planAutofill([{ ...list('request_type', options), tag }], PROFILE)).toEqual([]);
    }
    for (const type of ['checkbox', 'radio', 'submit']) {
      expect(planAutofill([field('Delete request', { type })], PROFILE)).toEqual([]);
    }
  });

  it('still sees the state in a list of a request form', () => {
    expect(chosen('request_state', ['AK', 'CA'])).toBe('CA');
    expect(planAutofill([{ ...list('request_place', ['Canada', 'United States']), autocomplete: 'country' }], PROFILE)).toEqual([
      { index: 0, key: 'country', value: 'United States' },
    ]);
  });
});

describe('country and state lists', () => {
  const NONE: [string, string] = ['', 'Select…'];

  it.each<[string, (string | [string, string])[], string]>([
    ['US', ['CA', 'US'], 'US'],
    ['USA', ['CAN', 'USA'], 'USA'],
    ['United States', ['Canada', 'United States'], 'United States'],
    ['United States of America', ['United States Minor Outlying Islands', 'United States of America'], 'United States of America'],
    ['upper case', ['CANADA', ' UNITED STATES '], ' UNITED STATES '],
    ['a value of its own', [['38', 'Canada'], ['226', 'United States']], '226'],
    ['a lower-case code', [['ca', 'Kanada'], ['us', 'Vereinigte Staaten']], 'us'],
    ['punctuation', ['U.S.A.'], 'U.S.A.'],
  ])('finds the country as %s', (_name, options, value) => {
    expect(planAutofill([list('Residence - Country', [NONE, ...options])], PROFILE)).toEqual([{ index: 0, key: 'country', value }]);
  });

  it.each<[string, (string | [string, string])[], string]>([
    ['CA', ['AK', 'CA'], 'CA'],
    ['ca', ['ak', 'ca'], 'ca'],
    ['California', ['Alaska', 'California'], 'California'],
    ['a value of its own', [['2', 'Alaska'], ['5', 'CALIFORNIA']], '5'],
    ['US-CA', [['US-AK', 'AK'], ['US-CA', 'Calif.']], 'US-CA'],
    ['code and name', [['5', 'CA - California']], '5'],
  ])('finds the state as %s', (_name, options, value) => {
    for (const hint of ['state', 'Residence - State', 'State of Residence']) {
      expect(planAutofill([list(hint, [NONE, ...options])], PROFILE)).toEqual([{ index: 0, key: 'state', value }]);
    }
  });

  it('leaves a list without the right option', () => {
    expect(planAutofill([list('country', [NONE, 'Canada']), list('state', [NONE, 'Ontario']), list('state')], PROFILE)).toEqual([]);
    expect(planAutofill([list('country_code', [['+1', '+1'], ['+44', '+44']])], PROFILE)).toEqual([]);
  });

  it('uses another country, and then no US state', () => {
    const fields = [list('country', [['CA', 'Canada'], ['US', 'United States']]), list('state', ['ON', 'CA'])];
    expect(planAutofill(fields, at('1 King St, Toronto, ON M5H 1A1, Canada'))).toEqual([{ index: 0, key: 'country', value: 'CA' }]);
  });

  it('types the country into a text field, or its code where there is no room', () => {
    expect(plan(field('country'))).toEqual({ country: 'United States' });
    expect(plan(field('country', { maxLength: 2 }))).toEqual({ country: 'US' });
  });

  it('says what to look for in a list that the page draws itself', () => {
    const [fill] = planAutofill([field('State', { tag: 'combobox', type: '' })], PROFILE);
    expect(fill).toMatchObject({ key: 'state', value: 'California' });
    expect(fill!.spellings).toEqual(expect.arrayContaining(['CA', 'California']));
  });
});

describe('fillBasicInfo', () => {
  const COUNTRIES = ['Canada', 'United States'];

  /** A form whose list of states follows from the country, `loadMs` after it was chosen. */
  function dependentForm(loadMs: number) {
    const values: Record<string, string> = {};
    const log: string[] = [];
    let clock = 0;
    let countrySetAt = Infinity;
    let current: FormField[] = [];
    const form: AutofillForm = {
      async read() {
        const states = clock - countrySetAt >= loadMs ? ['Alaska', 'California'] : [];
        // The state comes first on the page, and is there before it has any options.
        current = [list('State of Residence', states), field('first_name'), list('Country', COUNTRIES), field('email')].filter(
          ({ hints }) => !values[hints[0]!],
        );
        return current;
      },
      async fill(fills) {
        for (const { index, value } of fills) {
          const hint = current[index]!.hints[0]!;
          values[hint] = value;
          log.push(hint);
          if (hint === 'Country') countrySetAt = clock;
        }
        return fills.map(({ index }) => index);
      },
      async wait(ms) {
        clock += ms;
        log.push(`wait ${ms}`);
      },
    };
    return { form, values, log };
  }

  it('chooses the country first and waits, so that the states are there to choose from', async () => {
    const { form, values, log } = dependentForm(150);
    expect(await fillBasicInfo(form, PROFILE)).toEqual({ filledCount: 4, fields: ['First name', 'Email', 'Country', 'State'] });
    expect(log).toEqual(['Country', 'wait 150', 'State of Residence', 'first_name', 'email']);
    expect(values).toMatchObject({ Country: 'United States', 'State of Residence': 'California' });
  });

  it('looks for the state once more when the page has to load the list', async () => {
    const { form, values, log } = dependentForm(500);
    expect((await fillBasicInfo(form, PROFILE)).filledCount).toBe(4);
    expect(log.at(-1)).toBe('State of Residence');
    expect(values['State of Residence']).toBe('California');
  });

  it('does not wait on a form without a country, and counts only what was filled', async () => {
    const waits: number[] = [];
    const form: AutofillForm = {
      read: async () => [field('email'), field('phone')],
      fill: async () => [0],
      wait: async (ms) => void waits.push(ms),
    };
    expect(await fillBasicInfo(form, PROFILE)).toEqual({ filledCount: 1, fields: ['Email'] });
    expect(waits).toEqual([]);
  });
});

describe('another email address', () => {
  const OTHER = 'other@example.com';
  const FIELDS = [
    field('first_name', { filled: 'other' }),
    field('email', { type: 'email', filled: 'email' }),
    field('confirm_email', { filled: 'email' }),
    field('verify_email'),
    field('phone'),
    field('city'),
  ];

  it('takes the place of the first one in the profile, in empty fields only', () => {
    expect(planAutofill(FIELDS, PROFILE, { emailOverride: OTHER })).toEqual([
      { index: 3, key: 'email', value: OTHER },
      { index: 4, key: 'phone', value: '+1 (510) 555-0137' },
      { index: 5, key: 'city', value: 'Oakland' },
    ]);
    expect(toBasicFillProfile(PROFILE, OTHER)).toEqual({ ...toBasicFillProfile(PROFILE), email: OTHER });
    expect(planAutofill([field('email')], PROFILE, {})).toEqual([{ index: 0, key: 'email', value: 'sam@example.com' }]);
  });

  it('replaces the one in the email and confirmation fields, and touches nothing else', () => {
    expect(planAutofill(FIELDS, PROFILE, { emailOverride: OTHER, replaceEmail: true })).toEqual(
      [1, 2, 3].map((index) => ({ index, key: 'email', value: OTHER, replaces: true })),
    );
  });

  it('never replaces private details, other people’s addresses, checkboxes or other text', () => {
    const fields = [
      field('ssn', { filled: 'other' }),
      field('date_of_birth', { filled: 'other' }),
      field('password', { type: 'password', filled: 'other' }),
      field('email_password', { type: 'password', filled: 'email' }),
      field('email_opt_in', { type: 'checkbox', filled: 'other' }),
      field('agent_email', { type: 'email', filled: 'email' }),
      field('company_email', { type: 'email', filled: 'email' }),
      field('Why do you want your email removed?', { tag: 'textarea', type: '', filled: 'other' }),
      field('How should we email you', { filled: 'other' }),
      list('email', ['sam@example.com', OTHER]),
    ];
    expect(planAutofill(fields, PROFILE, { emailOverride: OTHER, replaceEmail: true })).toEqual([]);
  });

  it('skips a field without room for it', () => {
    expect(planAutofill([field('email', { maxLength: 5, filled: 'email' })], PROFILE, { emailOverride: OTHER, replaceEmail: true })).toEqual([]);
  });

  it('is entered in one step that asks for the filled fields as well', async () => {
    const reads: (boolean | undefined)[] = [];
    const entered: string[] = [];
    const form: AutofillForm = {
      async read(includeFilled) {
        reads.push(includeFilled);
        return FIELDS;
      },
      async fill(fills) {
        entered.push(...fills.map(({ index, value }) => `${index}: ${value}`));
        return fills.slice(1).map(({ index }) => index);
      },
      wait: async () => {},
    };
    expect(await fillBasicInfo(form, PROFILE, { emailOverride: OTHER, replaceEmail: true })).toEqual({ filledCount: 2, fields: ['Email'] });
    expect(reads).toEqual([true]);
    expect(entered).toEqual([`1: ${OTHER}`, `2: ${OTHER}`, `3: ${OTHER}`]);

    reads.length = 0;
    await fillBasicInfo(form, PROFILE, { emailOverride: OTHER });
    expect(reads.some(Boolean)).toBe(false);
    const empty: AutofillForm = { ...form, read: async () => [field('phone')] };
    expect(await fillBasicInfo(empty, PROFILE, { replaceEmail: true })).toEqual({ filledCount: 0, fields: [] });
  });
});

describe('toBasicFillProfile', () => {
  it('has the state and the country by code and by name, and nothing private', () => {
    const basic = toBasicFillProfile(PROFILE);
    expect(basic).toMatchObject({ stateCode: 'CA', stateName: 'California', country: 'United States', countryCode: 'US' });
    expect(Object.keys(basic).join()).not.toMatch(/ssn|dob|birth|license/i);
    expect(JSON.stringify(basic)).not.toMatch(/6789|X123|1988/);
  });

  it('has a name for every state', () => {
    for (const code of US_STATE_CODES) {
      expect(parseAddress(`1 Main St, Anytown, ${US_STATE_NAMES[code]} 12345`)).toMatchObject({ city: 'Anytown', state: code });
    }
  });
});

describe('parseCountry', () => {
  it.each([
    ['12 Main St, Oakland, CA 94607', 'US'],
    ['Oakland, California', 'US'],
    ['12 Main St, Oakland 94607-1234', 'US'],
    ['12 Main St, Somewhere, USA', 'US'],
    ['12 Main St, Somewhere, United States of America', 'US'],
    ['10 Downing Street, London SW1A 2AA, UK', 'GB'],
    ['1 High St, Edinburgh, Scotland', 'GB'],
    ['1 King St, Toronto, ON, Canada', 'CA'],
    ['1 Hay St, Perth, WA, Australia', 'AU'],
    ['Via Roma 1, Milano, MI 20121, Italy', 'IT'],
    ['Istiklal 1, Istanbul, Turkey', 'TR'],
  ])('reads "%s" as %s', (address, code) => {
    expect(parseCountry(address)?.code).toBe(code);
  });

  it('does not guess', () => {
    for (const address of ['', 'Somewhere', '10 Downing Street, London', 'Hauptstr. 1, 10115 Berlin']) {
      expect(parseCountry(address)).toBeUndefined();
    }
    expect(parseCountry()).toBeUndefined();
  });
});

describe('parseAddress', () => {
  it('reads one-line US addresses', () => {
    expect(parseAddress('12 Main St, Oakland, ca 94607-1234, USA')).toEqual({
      street: '12 Main St',
      city: 'Oakland',
      state: 'CA',
      zip: '94607-1234',
    });
    expect(parseAddress('Oakland, CA')).toEqual({ street: '', city: 'Oakland', state: 'CA', zip: '' });
    expect(parseAddress('1600 Pennsylvania Ave NW, Washington, D.C. 20500')).toMatchObject({ city: 'Washington', state: 'DC' });
    expect(parseAddress('5 Elm St, New York, New York 10001')).toMatchObject({ city: 'New York', state: 'NY' });
    expect(parseAddress('5 Elm St, Oakland, CA, 94607')).toMatchObject({ city: 'Oakland', state: 'CA', zip: '94607' });
    expect(parseAddress('12 Main St Oakland CA 94607')).toMatchObject({ street: '12 Main St Oakland', city: '', state: 'CA' });
    expect(parseAddress('10 Downing Street, London')).toBeUndefined();
    expect(parseAddress('10 Downing Street, London, UK')).toBeUndefined();
    expect(parseAddress('1 Hay St, Perth, WA, Australia')).toBeUndefined();
    expect(parseAddress()).toBeUndefined();
  });
});
