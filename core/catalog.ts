/** The brokers tracked by default, and what each one asks for before it removes a listing. */
import type {
  BrokerCategory,
  BrokerLinks,
  DataBroker,
  LookupKind,
  OptOutMethod,
  ProtectedProfile,
  RemovalTier,
  RiskLevel,
} from '../shared/types';
import { slugify } from './util';

export type CatalogBroker = Pick<
  DataBroker,
  | 'id'
  | 'name'
  | 'domain'
  | 'category'
  | 'riskLevel'
  | 'optOutMethod'
  | 'avgRemovalDays'
  | 'removalTier'
  | 'requiredInfoToRemove'
  | 'sharingRiskNote'
  | 'privacyEmail'
  | 'hasPublicSearch'
>;

type Entry = [
  name: string,
  domain: string,
  risk: RiskLevel,
  method: OptOutMethod,
  avgRemovalDays: number,
  tier: RemovalTier,
  requiredInfo: string[],
  sharingRiskNote: string,
];

const F = 'automated_form';
const C = 'ccpa_email';
const S = 'suppression_api';
const M = 'manual_verification';

const NAME = 'Full Name';
const EMAIL = 'Email Address (alias recommended)';
const URL = 'Listing URL';
const ADDRESS = 'Current Address';
const PHONE = 'Phone Number';
const DOB = 'Date of Birth';
const SSN = 'SSN Last 4';
const ID = 'Redacted Government ID';

// Notes for basic brokers: why sharing is low risk, and what to leave out.
const INBOX = 'Use a Cloaked alias or a separate inbox that you can check, not your main email.';
const FORM = `Low risk: the form needs the link to a listing that is already public, and an inbox for the confirmation link. ${INBOX}`;
const LETTER = `Low risk: a short written request with your name and the public listing is enough. ${INBOX} Leave out your date of birth and any ID.`;
const MARKETING = `Low risk: the company matches you on contact details it already holds, and offers a standard privacy opt-out. ${INBOX} Give only the address you want suppressed.`;
const AD_ID = `Low risk: ad-tech opt-outs match on an email address or browser, not on your identity. Submit the email you want suppressed, and no other details.`;
const RECORDS = `Low risk: the listing repeats public records, so the request reveals nothing new. ${INBOX}`;
const PROPERTY = `Low risk: ownership data comes from public county records, and the request only points to the property page. ${INBOX} The county’s own record stays public.`;
const BUSINESS = `Low risk: the request only needs the work contact details already on the profile. Send it from that work address or a separate inbox, and do not add a personal phone number.`;

const BROKERS: Record<BrokerCategory, Entry[]> = {
  people_search: [
    ['Whitepages', 'whitepages.com', 'high', M, 7, 'sensitive', [NAME, URL, 'Phone Verification Call'],
      'Unregulated people-search site. It confirms opt-outs with an automated call, which proves that your number is live. Use a secondary or VoIP number you can answer once, not your main mobile, and give no other details.'],
    ['Spokeo', 'spokeo.com', 'high', F, 5, 'basic', [URL, EMAIL], FORM],
    ['Radaris', 'radaris.com', 'high', M, 14, 'sensitive', [NAME, URL, EMAIL, 'Phone Verification SMS'],
      'Unregulated aggregator with a record of slow or incomplete removals. Claiming your profile links a working email and mobile to it. Use a Cloaked alias or separate inbox and a secondary number, and never upload ID. If you would rather not verify, send the opt-out letter instead.'],
    ['MyLife', 'mylife.com', 'high', M, 21, 'sensitive', [NAME, DOB, ADDRESS, EMAIL, 'Phone Verification Call'],
      'Unregulated “reputation” site that has faced US government action over its sales practices. Treat anything you send as data it may keep. Use a Cloaked alias or separate inbox, offer only your birth year, and never send ID, payment details or your SSN.'],
    ['FastPeopleSearch', 'fastpeoplesearch.com', 'high', F, 3, 'basic', [NAME, URL, EMAIL], FORM],
    ['TruePeopleSearch', 'truepeoplesearch.com', 'high', F, 3, 'basic', [NAME, URL, EMAIL], FORM],
    ['PeopleFinder', 'peoplefinder.com', 'medium', F, 7, 'basic', [NAME, URL, EMAIL], FORM],
    ['USPhoneBook', 'usphonebook.com', 'medium', F, 4, 'basic', [NAME, URL, EMAIL], FORM],
    ['Nuwber', 'nuwber.com', 'high', F, 10, 'basic', [URL, EMAIL], FORM],
    ['PeekYou', 'peekyou.com', 'medium', F, 14, 'basic', [NAME, URL, EMAIL], FORM],
    ["That'sThem", 'thatsthem.com', 'medium', F, 5, 'basic', [NAME, ADDRESS, EMAIL],
      `Low risk: the form only repeats the name and address already on the listing. ${INBOX} Leave optional fields such as phone number blank.`],
    ['FamilyTreeNow', 'familytreenow.com', 'high', F, 5, 'basic', [NAME, URL, EMAIL], FORM],
    ['CocoFinder', 'cocofinder.com', 'medium', C, 10, 'basic', [NAME, URL, EMAIL], LETTER],
    ['SearchPeopleFree', 'searchpeoplefree.com', 'medium', F, 5, 'basic', [NAME, URL, EMAIL], FORM],
    ['AnyWho', 'anywho.com', 'low', F, 7, 'basic', [NAME, URL, EMAIL], FORM],
    ['ZabaSearch', 'zabasearch.com', 'medium', F, 10, 'basic', [NAME, URL, EMAIL],
      `Low risk to start: the first step needs only your listing and an inbox. ${INBOX} Its results come from Intelius, so if you are sent to the PeopleConnect suppression center and asked for a date of birth, decide on that under Intelius.`],
    ['411.com', '411.com', 'low', F, 7, 'basic', [NAME, URL, EMAIL], FORM],
    ['Addresses.com', 'addresses.com', 'low', C, 10, 'basic', [NAME, URL, EMAIL], LETTER],
    ['PeopleWhiz', 'peoplewhiz.com', 'medium', F, 10, 'basic', [NAME, URL, EMAIL], FORM],
    ['Pipl', 'pipl.com', 'medium', C, 30, 'sensitive', [NAME, EMAIL, PHONE, DOB],
      'Identity-data supplier for businesses, with no public listing to point to, so it asks for details to match you against its index. That can confirm or add data. Send one email and one phone number you know are already exposed, and offer only your birth year.'],
    ['IDCrawl', 'idcrawl.com', 'medium', F, 7, 'basic', [NAME, URL, EMAIL], FORM],
  ],
  background_check: [
    ['BeenVerified', 'beenverified.com', 'high', F, 7, 'sensitive', [NAME, URL, EMAIL, DOB],
      'Background-check aggregator that is not a consumer reporting agency, so FCRA protections do not apply. It may use your date of birth to tell you apart from people with the same name. Pick your record by age and city first, use a Cloaked alias or separate inbox, and give your birth date only if you cannot be matched without it.'],
    ['TruthFinder', 'truthfinder.com', 'high', F, 10, 'sensitive', [NAME, EMAIL, DOB],
      'Unregulated background-check site run by PeopleConnect. Its suppression center matches you by email and date of birth. One request can cover Intelius, Instant Checkmate and US Search too, so you share this once. Use a Cloaked alias or separate inbox.'],
    ['Intelius', 'intelius.com', 'high', F, 7, 'sensitive', [NAME, EMAIL, DOB],
      'Unregulated people-search site run by PeopleConnect. Its suppression center asks for your date of birth to find your records. Check whether a TruthFinder or Instant Checkmate request already covers you before sharing it again, and use a Cloaked alias or separate inbox.'],
    ['Instant Checkmate', 'instantcheckmate.com', 'high', F, 10, 'sensitive', [NAME, EMAIL, DOB],
      'Unregulated background-check site run by PeopleConnect. It asks for your date of birth through the same suppression center as TruthFinder and Intelius. Make one request for all of them, use a Cloaked alias or separate inbox, and decline any request for ID.'],
    ['CheckPeople', 'checkpeople.com', 'medium', F, 7, 'basic', [NAME, URL, EMAIL], FORM],
    ['PeopleLooker', 'peoplelooker.com', 'medium', F, 7, 'basic', [NAME, URL, EMAIL], FORM],
    ['CyberBackgroundChecks', 'cyberbackgroundchecks.com', 'high', F, 5, 'sensitive', [NAME, URL, EMAIL, DOB],
      'Unregulated aggregator that says little about who runs it. It may ask for your date of birth to confirm the record, which adds an exact date to a listing that often shows only your age. Try the listing link and an alias or separate inbox first, and never send ID.'],
    ['US Search', 'ussearch.com', 'medium', F, 7, 'sensitive', [NAME, EMAIL, DOB],
      'Unregulated people-search site run by PeopleConnect. It uses the same suppression center as Intelius and TruthFinder, which asks for your date of birth. Skip this one if you have already made that request.'],
    ['SmartBackgroundChecks', 'smartbackgroundchecks.com', 'medium', F, 5, 'basic', [NAME, URL, EMAIL], FORM],
    ['Advanced Background Checks', 'advancedbackgroundchecks.com', 'high', F, 5, 'basic', [NAME, URL, EMAIL], FORM],
  ],
  marketing_adtech: [
    ['Acxiom', 'acxiom.com', 'high', C, 45, 'basic', [NAME, ADDRESS, EMAIL], MARKETING],
    ['Epsilon', 'epsilon.com', 'high', C, 45, 'basic', [NAME, ADDRESS, EMAIL], MARKETING],
    ['Oracle Data Cloud', 'oracle.com', 'medium', C, 45, 'basic', [NAME, EMAIL], MARKETING],
    ['LiveRamp', 'liveramp.com', 'medium', S, 30, 'basic', ['Email Address to Suppress'],
      'Low risk: LiveRamp matches on hashed email addresses, so it needs the address you want suppressed. An alias will not match your record. Submit no other details.'],
    ['Data Axle', 'data-axle.com', 'medium', C, 30, 'basic', [NAME, ADDRESS, EMAIL], MARKETING],
    ['Lotame', 'lotame.com', 'low', S, 14, 'basic', ['Browser or Device Advertising ID'],
      'Low risk: the opt-out applies to your browser or device and needs no name. Repeat it on each browser you use, and after clearing cookies.'],
    ['Claritas', 'claritas.com', 'low', C, 30, 'basic', [NAME, ADDRESS, EMAIL], MARKETING],
    ['Throtle', 'throtle.io', 'low', S, 21, 'basic', [NAME, 'Email Address to Suppress'], AD_ID],
    ['Alesco Data', 'alescodata.com', 'low', C, 30, 'basic', [NAME, ADDRESS, EMAIL], MARKETING],
  ],
  financial_credit: [
    ['LexisNexis', 'lexisnexis.com', 'high', M, 30, 'sensitive', [NAME, ADDRESS, DOB, ID, 'Proof of Address', SSN],
      'Its consumer reports are regulated under the FCRA, so it must verify you and may use what you send only for limited purposes. It is much safer than a people-search site, but it is still sensitive. Use only its official consumer portal, cover the photo and ID number on your license, and share your SSN digits only if there is no other way to match you.'],
    ['CoreLogic', 'corelogic.com', 'medium', C, 45, 'sensitive', [NAME, ADDRESS, DOB, SSN],
      'Property and financial data company with some FCRA-regulated reporting services. Identity checks are normal here, but its marketing data can often be opted out with less. Ask for a marketing and sale opt-out using your name and address first, and give SSN digits only through its official form.'],
    ['Equifax Marketing', 'equifax.com', 'high', S, 30, 'sensitive', [NAME, ADDRESS, DOB, SSN],
      'Nationwide credit bureau, regulated under the FCRA, that already holds these details. Sharing them on its official site adds little new exposure. This stops marketing use and does not delete your credit file. Type the address of the site yourself, never follow an emailed link, and consider a free credit freeze too.'],
    ['Experian Data Solutions', 'experian.com', 'high', S, 30, 'sensitive', [NAME, ADDRESS, DOB, SSN],
      'Nationwide credit bureau, regulated under the FCRA, that already holds these details. This covers marketing data and does not delete your credit file. Use only the official privacy form, leave optional phone and email fields blank, and decline paid monitoring offers.'],
    ['TransUnion TrueAudience', 'transunion.com', 'medium', S, 30, 'sensitive', [NAME, ADDRESS, DOB, SSN],
      'Marketing arm of a nationwide credit bureau regulated under the FCRA. The parent company already holds these details, so an opt-out on its official site adds little new exposure. Start with your name and address, and add SSN digits only if it cannot match you.'],
    ['Innovis', 'innovis.com', 'medium', C, 30, 'sensitive', [NAME, ADDRESS, DOB, SSN, ID],
      'Smaller credit bureau, regulated under the FCRA. Identity checks are a legal duty here, not a data grab. Use its official form or post the request, cover the photo and ID number on any license copy, and write “for Innovis identity verification only” across it.'],
    ['ChexSystems', 'chexsystems.com', 'medium', M, 30, 'sensitive', [NAME, ADDRESS, DOB, SSN, ID],
      'Bank-account reporting agency, regulated under the FCRA. It cannot delete accurate records, but it must correct errors and offers a free security freeze. Its own forms may ask for a full SSN: enter that only on the official site or by phone, never by email, and redact any ID copy.'],
  ],
  public_records: [
    ['ClustrMaps', 'clustrmaps.com', 'medium', F, 5, 'basic', [NAME, URL, EMAIL], RECORDS],
    ['VoterRecords', 'voterrecords.com', 'medium', F, 7, 'basic', [NAME, URL, EMAIL],
      `Low risk: the listing repeats public voter rolls, so the request reveals nothing new. ${INBOX} The state’s own roll stays public unless you qualify for a confidentiality program.`],
    ['PublicDataUSA', 'publicdatausa.com', 'medium', F, 10, 'basic', [NAME, URL, EMAIL], RECORDS],
    ['NeighborWho', 'neighborwho.com', 'medium', F, 7, 'basic', [NAME, URL, EMAIL], RECORDS],
    ['PropertyShark', 'propertyshark.com', 'low', C, 14, 'basic', [NAME, 'Property Address', EMAIL], PROPERTY],
    ['Rehold', 'rehold.com', 'medium', F, 10, 'basic', [URL, EMAIL], RECORDS],
    ['BlockShopper', 'blockshopper.com', 'low', C, 21, 'basic', [NAME, URL, EMAIL], PROPERTY],
    ['Homemetry', 'homemetry.com', 'low', F, 10, 'basic', [URL, EMAIL], RECORDS],
    ['OfficialUSA', 'officialusa.com', 'medium', F, 10, 'basic', [NAME, URL, EMAIL], RECORDS],
    ['Ownerly', 'ownerly.com', 'medium', F, 7, 'basic', [NAME, 'Property Address', EMAIL], PROPERTY],
  ],
  b2b_leadgen: [
    ['ZoomInfo', 'zoominfo.com', 'high', M, 14, 'sensitive', [NAME, 'Business Email Address', 'Email Verification Code'],
      'Unregulated sales database. Its privacy center sends a code to the email on your profile, which confirms that the address is live and yours. Verify only the business email it already lists, never add a personal email or mobile, and ask to be put on its suppression list.'],
    ['Apollo.io', 'apollo.io', 'medium', F, 10, 'basic', [NAME, 'Work Email Address'], BUSINESS],
    ['Lusha', 'lusha.com', 'medium', C, 14, 'basic', [NAME, 'Work Email Address'], BUSINESS],
    ['Clearbit', 'clearbit.com', 'low', C, 14, 'basic', ['Work Email Address'], BUSINESS],
    ['RocketReach', 'rocketreach.co', 'medium', F, 10, 'basic', [NAME, URL, 'Work Email Address'], BUSINESS],
    ['Seamless.AI', 'seamless.ai', 'medium', C, 14, 'basic', [NAME, 'Work Email Address'], BUSINESS],
    ['Dun & Bradstreet', 'dnb.com', 'low', C, 30, 'basic', [NAME, 'Company Name', 'Work Email Address'], BUSINESS],
    ['ContactOut', 'contactout.com', 'low', F, 10, 'basic', [NAME, URL, 'Work Email Address'], BUSINESS],
  ],
};

/** Addresses that take privacy requests. The user sees and can change the address before anything is sent. */
const PRIVACY_EMAILS: Record<string, string> = {
  'cocofinder.com': 'support@cocofinder.com',
  'pipl.com': 'privacy@pipl.com',
  'acxiom.com': 'privacy@acxiom.com',
  'epsilon.com': 'privacy@epsilon.com',
  'oracle.com': 'privacy@oracle.com',
  'liveramp.com': 'privacy@liveramp.com',
  'data-axle.com': 'privacy@data-axle.com',
  'claritas.com': 'privacy@claritas.com',
  'alescodata.com': 'privacy@alescodata.com',
  'lexisnexis.com': 'privacy@lexisnexis.com',
  'corelogic.com': 'privacy@corelogic.com',
  'propertyshark.com': 'privacy@propertyshark.com',
  'blockshopper.com': 'privacy@blockshopper.com',
  'zoominfo.com': 'privacy@zoominfo.com',
  'apollo.io': 'privacy@apollo.io',
  'lusha.com': 'privacy@lusha.com',
  'clearbit.com': 'privacy@clearbit.com',
  'rocketreach.co': 'privacy@rocketreach.co',
  'seamless.ai': 'privacy@seamless.ai',
  'dnb.com': 'privacy@dnb.com',
};

/** Besides every marketing and credit company: these show their records only to paying customers. */
const CUSTOMERS_ONLY = new Set(['pipl.com', 'apollo.io', 'lusha.com', 'clearbit.com', 'seamless.ai', 'dnb.com']);

const hasPublicSearch = (category: BrokerCategory, domain: string) =>
  category !== 'marketing_adtech' && category !== 'financial_credit' && !CUSTOMERS_ONLY.has(domain);

export const BROKER_CATALOG: CatalogBroker[] = (Object.entries(BROKERS) as [BrokerCategory, Entry[]][]).flatMap(
  ([category, entries]) =>
    entries.map(([name, domain, riskLevel, optOutMethod, avgRemovalDays, removalTier, requiredInfoToRemove, sharingRiskNote]) => ({
      id: `brk_${slugify(name)}`,
      name,
      domain,
      category,
      riskLevel,
      optOutMethod,
      avgRemovalDays,
      removalTier,
      requiredInfoToRemove,
      sharingRiskNote,
      ...(PRIVACY_EMAILS[domain] && { privacyEmail: PRIVACY_EMAILS[domain] }),
      hasPublicSearch: hasPublicSearch(category, domain),
    })),
);

/** For brokers added by the user, about which nothing is known. */
export const CUSTOM_REQUIRED_INFO = [NAME, EMAIL];
export const CUSTOM_SHARING_NOTE: Record<RemovalTier, string> = {
  basic: `You added this broker, so its opt-out process has not been reviewed. Start with your name and the listing link only. ${INBOX} If it asks for ID, your SSN or a date of birth, stop and weigh that up first.`,
  sensitive: `You added this broker, and it asks for private information. Check who runs it before sharing anything. ${INBOX} Cover the photo and number on any ID, and send only what it cannot do without.`,
};

// ---------------------------------------------------------------- Links

/** Turns an identifier into a search address, or undefined when it is not in the form the site needs. */
type SearchUrl = (value: string) => string | undefined;

interface SiteLinks {
  /** Search page, for identifiers without a `search` entry. Defaults to the home page. */
  lookup?: string;
  /** Defaults to the home page, whose footer usually links to the privacy or opt-out page. */
  optOut?: string;
  search?: Partial<Record<LookupKind, SearchUrl>>;
}

const enc = encodeURIComponent;
const words = (value: string) => value.replace(/[^\p{L}\p{N}'\s-]/gu, ' ').trim().split(/\s+/).filter(Boolean);
const joined = (value: string, separator: string) => words(value).map(enc).join(separator);

/** 415-555-0137, for US and Canadian numbers only. */
const dashed = (phone: string): string | undefined => {
  const match = /^1?(\d{3})(\d{3})(\d{4})$/.exec(phone.replace(/\D/g, ''));
  return match ? match.slice(1).join('-') : undefined;
};
const byPhone =
  (build: (number: string) => string): SearchUrl =>
  (value) => {
    const number = dashed(value);
    return number && build(number);
  };
const byName =
  (build: (name: string) => string, separator = '-'): SearchUrl =>
  (value) => {
    const name = joined(value, separator);
    return name && build(name);
  };
/** Splits "12 Main St, Oakland, CA 94607" into the street and the rest. */
const byAddress =
  (build: (street: string, cityState: string) => string): SearchUrl =>
  (value) => {
    const comma = value.indexOf(',');
    return comma > 0 ? build(value.slice(0, comma).trim(), value.slice(comma + 1).trim()) : undefined;
  };

/** Intelius, TruthFinder, Instant Checkmate and US Search share one suppression center. */
const PEOPLE_CONNECT = 'https://suppression.peopleconnect.us/login';

/** Known pages by domain. A site without a confirmed opt-out page is left out, and falls back to its home page. */
const SITE_LINKS: Record<string, SiteLinks> = {
  // People search
  'whitepages.com': {
    optOut: 'https://www.whitepages.com/suppression-requests',
    search: {
      phone: byPhone((n) => `https://www.whitepages.com/phone/1-${n}`),
      name: byName((n) => `https://www.whitepages.com/name/${n}`),
    },
  },
  'spokeo.com': {
    optOut: 'https://www.spokeo.com/optout',
    search: { name: byName((n) => `https://www.spokeo.com/${n}`) },
  },
  'radaris.com': { optOut: 'https://radaris.com/control/privacy' },
  'mylife.com': { optOut: 'https://www.mylife.com/ccpa/index.pubview' },
  'fastpeoplesearch.com': {
    optOut: 'https://www.fastpeoplesearch.com/removal',
    search: {
      phone: byPhone((n) => `https://www.fastpeoplesearch.com/${n}`),
      name: byName((n) => `https://www.fastpeoplesearch.com/name/${n.toLowerCase()}`),
    },
  },
  'truepeoplesearch.com': {
    optOut: 'https://www.truepeoplesearch.com/removal',
    search: {
      phone: byPhone((n) => `https://www.truepeoplesearch.com/resultphone?phoneno=${n}`),
      email: (value) => `https://www.truepeoplesearch.com/resultemail?email=${enc(value)}`,
      name: byName((n) => `https://www.truepeoplesearch.com/results?name=${n}`, '%20'),
      address: byAddress(
        (street, city) =>
          `https://www.truepeoplesearch.com/resultaddress?streetaddress=${enc(street)}&citystatezip=${enc(city)}`,
      ),
    },
  },
  'usphonebook.com': {
    optOut: 'https://www.usphonebook.com/opt-out',
    search: {
      phone: byPhone((n) => `https://www.usphonebook.com/${n}`),
      name: byName((n) => `https://www.usphonebook.com/${n.toLowerCase()}`),
    },
  },
  'nuwber.com': {
    optOut: 'https://nuwber.com/removal/link',
    search: { name: byName((n) => `https://nuwber.com/search?name=${n}`, '%20') },
  },
  'peekyou.com': {
    optOut: 'https://www.peekyou.com/about/contact/optout/',
    search: { name: byName((n) => `https://www.peekyou.com/${n.toLowerCase()}`, '_') },
  },
  'thatsthem.com': {
    optOut: 'https://thatsthem.com/optout',
    search: {
      phone: byPhone((n) => `https://thatsthem.com/phone/${n}`),
      email: (value) => `https://thatsthem.com/email/${enc(value)}`,
      name: byName((n) => `https://thatsthem.com/name/${n}`),
      address: byAddress((street, city) => `https://thatsthem.com/address/${joined(`${street} ${city}`, '-')}`),
    },
  },
  'familytreenow.com': { optOut: 'https://www.familytreenow.com/optout' },
  'cocofinder.com': { optOut: 'https://cocofinder.com/remove-my-info' },
  'searchpeoplefree.com': { optOut: 'https://www.searchpeoplefree.com/opt-out' },
  // AnyWho sends opt-outs to Spokeo, which runs its results.
  'anywho.com': { optOut: 'https://www.anywho.com/optout' },
  'zabasearch.com': { optOut: 'https://www.zabasearch.com/block_records/' },
  '411.com': {
    optOut: 'https://www.411.com/suppression-requests',
    search: { phone: byPhone((n) => `https://www.411.com/phone/1-${n}`) },
  },
  'addresses.com': { optOut: 'https://www.addresses.com/optout.php' },
  'peoplewhiz.com': { optOut: 'https://www.peoplewhiz.com/remove-my-info' },
  'pipl.com': { optOut: 'https://pipl.com/personal-information-removal-request' },
  'idcrawl.com': {
    optOut: 'https://www.idcrawl.com/opt-out',
    search: { name: byName((n) => `https://www.idcrawl.com/${n.toLowerCase()}`) },
  },

  // Background checks
  'beenverified.com': { optOut: 'https://www.beenverified.com/app/optout/search' },
  'truthfinder.com': { optOut: PEOPLE_CONNECT },
  'intelius.com': { optOut: PEOPLE_CONNECT },
  'instantcheckmate.com': { optOut: PEOPLE_CONNECT },
  'ussearch.com': { optOut: PEOPLE_CONNECT },
  'checkpeople.com': { optOut: 'https://checkpeople.com/opt-out' },
  'peoplelooker.com': { optOut: 'https://www.peoplelooker.com/app/optout/search' },
  'cyberbackgroundchecks.com': { optOut: 'https://www.cyberbackgroundchecks.com/removal' },
  'smartbackgroundchecks.com': { optOut: 'https://www.smartbackgroundchecks.com/optout' },
  'advancedbackgroundchecks.com': { optOut: 'https://www.advancedbackgroundchecks.com/opt-out' },

  // Marketing and ad tech
  'acxiom.com': { optOut: 'https://www.acxiom.com/optout/' },
  'epsilon.com': { optOut: 'https://legal.epsilon.com/dsr/' },
  'oracle.com': { optOut: 'https://www.oracle.com/legal/data-privacy-inquiry-form/' },
  'liveramp.com': { optOut: 'https://liveramp.com/opt_out/' },
  'data-axle.com': { optOut: 'https://www.data-axle.com/privacy-policy/' },
  'lotame.com': { optOut: 'https://www.lotame.com/privacy/' },
  'claritas.com': { optOut: 'https://claritas.com/privacy-legal/' },

  // Financial and credit
  'lexisnexis.com': {
    lookup: 'https://consumer.risk.lexisnexis.com/',
    optOut: 'https://optout.lexisnexis.com/',
  },
  'equifax.com': { optOut: 'https://myprivacy.equifax.com/personal-info' },
  'experian.com': { optOut: 'https://consumerprivacy.experian.com/' },
  'transunion.com': { optOut: 'https://www.transunion.com/consumer-privacy' },
  'innovis.com': { optOut: 'https://www.innovis.com/personal/securityFreeze' },
  'chexsystems.com': { optOut: 'https://www.chexsystems.com/security-freeze/place-freeze' },

  // Public records
  'clustrmaps.com': { optOut: 'https://clustrmaps.com/bl/opt-out' },
  'neighborwho.com': { optOut: 'https://www.neighborwho.com/app/optout/search' },
  'ownerly.com': { optOut: 'https://www.ownerly.com/app/optout/search' },
  'propertyshark.com': { optOut: 'https://www.propertyshark.com/mason/text/privacy.html' },
  'voterrecords.com': { optOut: 'https://voterrecords.com/faq' },

  // B2B lead generation
  'zoominfo.com': { optOut: 'https://www.zoominfo.com/update/remove' },
  'apollo.io': { optOut: 'https://www.apollo.io/privacy-policy/remove' },
  'lusha.com': { optOut: 'https://www.lushaprivacy.com/removal-form/' },
  'clearbit.com': { optOut: 'https://clearbit.com/privacy-policy' },
  'rocketreach.co': { optOut: 'https://rocketreach.co/remove-profile' },
  'seamless.ai': { optOut: 'https://seamless.ai/policies/privacy-policy' },
  'dnb.com': { optOut: 'https://www.dnb.com/utility-pages/privacy-policy.html' },
  'contactout.com': { optOut: 'https://contactout.com/optout' },
};

export interface LookupQuery {
  kind: LookupKind;
  value: string;
}

/**
 * The best search that the site has an address for, given what the profile contains, or undefined when there is
 * none. The name comes first: it is what these sites are searched by, and says less than the other identifiers.
 */
export function findProfileSearch(
  { domain }: Pick<DataBroker, 'domain'>,
  profile: ProtectedProfile,
): (LookupQuery & { url: string }) | undefined {
  const search = SITE_LINKS[domain]?.search ?? {};
  const names = [profile.fullName, ...profile.formerNames];
  const isFullName = (name: string) => words(name).length > 1;
  const candidates: [LookupKind, string[]][] = [
    ['name', names.filter(isFullName)],
    ['phone', profile.phones],
    ['email', profile.emails],
    ['address', profile.addresses],
    ['name', names.filter((name) => !isFullName(name))],
  ];
  for (const [kind, values] of candidates) {
    for (const value of values) {
      const url = search[kind]?.(value.trim());
      if (url) return { kind, value, url };
    }
  }
  return undefined;
}

/** The opt-out page on record: the registry's, or else the one known here. Undefined when there is neither. */
export const getKnownOptOutUrl = (broker: Pick<DataBroker, 'domain' | 'optOutUrl'>): string | undefined =>
  broker.optOutUrl ?? SITE_LINKS[broker.domain]?.optOut;

/**
 * Where to look up a listing and where to opt out, for one identifier or for the best one in a profile. The lookup
 * address includes the identifier only on sites with a known search address for it, so opening it tells that site
 * what is being looked up. An opt-out page from the broker registry comes before the one known here.
 */
export function getBrokerLinks(
  broker: Pick<DataBroker, 'domain' | 'optOutUrl'>,
  query?: LookupQuery | ProtectedProfile,
): BrokerLinks {
  const home = `https://${broker.domain}`;
  const { lookup = home, search } = SITE_LINKS[broker.domain] ?? {};
  const searchUrl =
    query && ('kind' in query ? search?.[query.kind]?.(query.value.trim()) : findProfileSearch(broker, query)?.url);
  return { lookupUrl: searchUrl || lookup, optOutUrl: getKnownOptOutUrl(broker) ?? home };
}
