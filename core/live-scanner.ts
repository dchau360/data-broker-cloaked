/**
 * Looks a profile up on the live sites of data brokers, with one plain page request each. A CAPTCHA or any other
 * bot check ends the attempt: it is reported to the user, who can look at the site themselves, and never bypassed.
 *
 * A result is only as strong as the page behind it, so `clear` means that a search for the profile loaded and
 * showed no match. A site that cannot be searched by address is reported as such and is not contacted.
 */
import { REGISTRY_RAW_URL } from '../shared/registry';
import type { DataBroker, LiveCheckOutcome, LookupKind, ProtectedProfile, ScanProgressEvent } from '../shared/types';
import { findProfileSearch, getBrokerLinks } from './catalog';
import { detectParkedOrForSale, rootDomain } from './domain-trust';
import { maskAddress, maskEmail, maskEmployer, maskPhone } from './exposure';
import { mapConcurrent } from './util';

export interface LiveCheckResult {
  brokerId: string;
  outcome: LiveCheckOutcome;
  checkedUrl: string;
  /** Why the check ended this way, in words for the user. */
  note: string;
  httpStatus?: number;
  /** Set only for `exposed`. */
  matchedFields?: string[];
  /** Field label -> partially masked value that was found on the page. */
  matchedPreview?: Record<string, string>;
  /** Page text around the first match. */
  snippet?: string;
  /** Set only when the broker's domain is parked, for sale or gone. Never for a block, an error or a timeout. */
  defunctReason?: string;
}

export interface LiveCheckOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

export interface LiveScanOptions extends LiveCheckOptions {
  concurrency?: number;
  onProgress?: (progress: ScanProgressEvent) => void;
}

export const DEFAULT_TIMEOUT_MS = 8000;
export const DEFAULT_CONCURRENCY = 6;
const MAX_BODY_BYTES = 512 * 1024;
export const REQUEST_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  Accept: 'text/html,application/xhtml+xml',
};

// ---------------------------------------------------------------- Defunct domains

const DNS_NOT_FOUND = /\bENOTFOUND\b|\bEAI_NONAME\b/i;

/** True when a request failed because the host name does not exist. A timeout or a dropped connection is not that. */
export function isDnsNotFound(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const { name, code, message, cause } = error as { name?: unknown; code?: unknown; message?: unknown; cause?: unknown };
  if (name === 'TimeoutError' || name === 'AbortError') return false;
  const { code: causeCode, message: causeMessage } = (typeof cause === 'object' && cause !== null ? cause : {}) as {
    code?: unknown;
    message?: unknown;
  };
  // A code says exactly what went wrong, so the wording counts only without one.
  const known = [causeCode, code].find((value) => typeof value === 'string');
  if (known !== undefined) return known === 'ENOTFOUND' || known === 'EAI_NONAME';
  return [message, causeMessage, cause].some((text) => typeof text === 'string' && DNS_NOT_FOUND.test(text));
}

/** Why a broker counts as defunct when a request for `url` ended up on a parked page at `host`. */
export function parkedDefunctReason(brokerDomain: string, url: string, host = brokerDomain): string | undefined {
  // A link to somebody else's site that is for sale by now says nothing about the broker.
  if (rootDomain(url) !== rootDomain(brokerDomain)) return undefined;
  return `${brokerDomain} is parked or for sale (${host})`;
}

/**
 * Why a broker counts as defunct after a request failed with `error`, or undefined when it does not. The same DNS
 * error appears for every site while the computer is offline, and for a single subdomain that was taken down. So the
 * broker's own domain has to be missing as well, while a host that is known to exist still answers.
 */
export async function dnsDefunctReason(
  error: unknown,
  brokerDomain: string,
  { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS }: LiveCheckOptions = {},
): Promise<string | undefined> {
  if (!isDnsNotFound(error)) return undefined;
  const failureOf = (url: string): Promise<unknown> =>
    fetchImpl(url, {
      method: 'HEAD',
      redirect: 'manual',
      headers: REQUEST_HEADERS,
      signal: AbortSignal.timeout(timeoutMs),
    }).then(
      () => undefined,
      (failure: unknown) => failure ?? new Error('Request failed'),
    );
  const [bare, www] = await Promise.all([failureOf(`https://${brokerDomain}/`), failureOf(`https://www.${brokerDomain}/`)]);
  if (!isDnsNotFound(bare) || !isDnsNotFound(www)) return undefined;
  // Last, so that a connection lost during the check is noticed.
  const isOnline = (await failureOf(new URL('/', REGISTRY_RAW_URL).href)) === undefined;
  return isOnline ? `${brokerDomain} no longer exists (its domain name was not found)` : undefined;
}

// ---------------------------------------------------------------- Bot checks

/** The first match names the check, so specific products come before general wording. */
const CHALLENGE_MARKERS: [marker: RegExp, name: string][] = [
  [/cf-turnstile|challenge-platform|just a moment|attention required! \| cloudflare/i, 'Cloudflare anti-bot check'],
  [/perimeterx|_pxcaptcha/i, 'PerimeterX anti-bot check'],
  [/datadome/i, 'DataDome anti-bot check'],
  [/hcaptcha/i, 'hCaptcha'],
  [/g-recaptcha/i, 'reCAPTCHA'],
  [/verify you are human|are you a robot|bot protection/i, 'human-verification check'],
  [/access denied/i, 'access block'],
];
const BLOCKING_STATUSES = new Set([403, 429, 503]);

/** Says which bot check or block a response is, or returns null for an ordinary page. */
export function detectBotChallenge(status: number, body: string, headers?: Headers): string | null {
  const isCloudflare = headers?.get('cf-mitigated') === 'challenge';
  const name = isCloudflare
    ? 'Cloudflare anti-bot check'
    : CHALLENGE_MARKERS.find(([marker]) => marker.test(body))?.[1];
  if (name) return `Protected by ${name} (HTTP ${status}) — verify in built-in browser`;
  if (status === 429) return 'The site is limiting automated requests (HTTP 429) — verify in built-in browser';
  if (BLOCKING_STATUSES.has(status)) {
    return `The site refused an automated request (HTTP ${status}) — verify in built-in browser`;
  }
  return null;
}

// ---------------------------------------------------------------- Matching

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: "'" };

const decodeEntities = (text: string): string =>
  text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}));/gi, (entity, decimal, hex, name) => {
    if (name) return ENTITIES[String(name).toLowerCase()] ?? entity;
    const code = decimal ? Number(decimal) : Number.parseInt(String(hex), 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
  });

/** Puts text and identifiers in one form: no accents, plain apostrophes and single spaces. */
const normalize = (text: string): string =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/[‘’]/g, "'")
    .replace(/[‐‑–]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The text a reader of the page would see. An unclosed element runs to the end of the page, which also keeps each
 * expression linear on hostile input. The page title is left out because it repeats the search.
 */
export const visibleText = (html: string): string =>
  normalize(
    decodeEntities(
      html
        .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
        .replace(/<(script|style|noscript|template|title)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ')
        .replace(/<[a-z/!?][^>]*(?:>|$)/gi, ' '),
    ),
  );

const escapeRegExp = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&');
/** Matches as whole words, so that "Ann Lee" is not found in "Joann Leeds". */
const wholeWords = (pattern: string): RegExp => new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, 'giu');

/** "Sam Rivera", "Sam J. Rivera" or "Rivera, Sam". A single word is too common to identify anyone. */
function namePattern(name: string): RegExp | undefined {
  const parts = normalize(name).split(' ').filter(Boolean).map(escapeRegExp);
  if (parts.length < 2) return undefined;
  const last = parts.at(-1)!;
  const given = parts.slice(0, -1).join(' ');
  return wholeWords(`${given} (?:\\p{L}\\.? )?${last}|${last}, ${given}`);
}

const nationalNumber = (phone: string): string => phone.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');

function phonePattern(phone: string): RegExp | undefined {
  const digits = nationalNumber(phone);
  if (digits.length < 8) return undefined;
  const gap = '[\\s().-]{0,3}';
  const groups = digits.length === 10 ? [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6)] : [...digits];
  return new RegExp(`(?<!\\d)(?:\\+?1${gap})?${groups.join(gap)}(?!\\d)`, 'g');
}

/** 555-0137 without an area code. It belongs to someone in every area, so it only backs up another match. */
function localPhonePattern(phone: string): RegExp | undefined {
  const digits = nationalNumber(phone);
  return digits.length === 10
    ? new RegExp(`(?<!\\d[\\s().-]{0,3})${digits.slice(3, 6)}[\\s.-]${digits.slice(6)}(?!\\d)`, 'g')
    : undefined;
}

const emailPattern = (email: string): RegExp =>
  new RegExp(`(?<![\\w.+-])${escapeRegExp(normalize(email))}(?![\\w-]|\\.\\w)`, 'gi');

const STREET_SUFFIX =
  /^(?:street|st|avenue|ave|road|rd|lane|ln|drive|dr|court|ct|circle|cir|place|pl|boulevard|blvd|way|terrace|ter|parkway|pkwy|highway|hwy|trail|trl|square|sq|loop|apt|apartment|unit|suite|ste|#.*)\.?$/i;
const DIRECTION = /^(?:[nsew]|[ns][ew]|north|south|east|west)\.?$/i;

/** The house number with the street name, whatever the listing calls the kind of street. */
function streetPattern(address: string): RegExp | undefined {
  const [houseNumber, ...rest] = normalize(address.split(',')[0]!).split(' ');
  if (!houseNumber || !/^\d+[a-z]?$/i.test(houseNumber)) return undefined;
  const start = rest.length > 1 && DIRECTION.test(rest[0]!) ? 1 : 0;
  const end = rest.findIndex((word, i) => i > start && STREET_SUFFIX.test(word));
  const street = rest.slice(start, end === -1 ? undefined : end);
  if (!street.length) return undefined;
  return wholeWords(`${houseNumber} (?:[nsew]{1,2}\\.? |(?:north|south|east|west) )?${street.map(escapeRegExp).join(' ')}`);
}

/** The "Oakland, CA" in a one-line address. */
function cityState(address: string): string | undefined {
  const parts = normalize(address).split(',').map((part) => part.trim());
  const index = parts.findIndex((part, i) => i > 0 && /^[a-z]{2}(?: \d{5}(?:-\d{4})?)?$/i.test(part));
  return index > 0 && parts[index - 1] ? `${parts[index - 1]}, ${parts[index]!.slice(0, 2).toUpperCase()}` : undefined;
}

interface Finding {
  field: string;
  preview: string;
  index: number;
  count: number;
}

/** Looks for each value and describes the first one that is on the page. */
function find(
  text: string,
  field: string,
  values: string[],
  toPattern: (value: string) => RegExp | undefined,
  toPreview: (value: string) => string,
): Finding | undefined {
  for (const value of values) {
    const pattern = value.trim() && toPattern(value);
    const matches = pattern ? [...text.matchAll(pattern)] : [];
    if (matches.length) return { field, preview: toPreview(value), index: matches[0]!.index, count: matches.length };
  }
  return undefined;
}

const isFinding = (finding: Finding | undefined): finding is Finding => finding !== undefined;

function findProfile(text: string, profile: ProtectedProfile): Finding[] {
  const { fullName, formerNames, phones, emails, addresses, employers } = profile;
  const identifying = [
    find(text, 'Full Name', [fullName, ...formerNames], namePattern, (name) => name.trim()),
    find(text, 'Phone Number', phones, phonePattern, maskPhone),
    find(text, 'Email Address', emails, emailPattern, maskEmail),
    find(text, 'Current Address', addresses.slice(0, 1), streetPattern, maskAddress),
    find(text, 'Past Addresses', addresses.slice(1), streetPattern, maskAddress),
  ].filter(isFinding);
  // A city, an employer or a number without its area code is shared by many people, and is on many pages anyway.
  if (!identifying.length) return [];

  const cities = [...new Set(addresses.map(cityState).filter((place) => place !== undefined))];
  const has = (field: string) => identifying.some((finding) => finding.field === field);
  const supporting = [
    !has('Phone Number') && find(text, 'Phone Number', phones, localPhonePattern, maskPhone),
    find(text, 'City & State', cities, (place) => wholeWords(escapeRegExp(place).replace(', ', ',? ')), (place) => place),
    find(text, 'Employer', employers, (name) => wholeWords(escapeRegExp(normalize(name))), maskEmployer),
  ].filter((finding) => finding !== false).filter(isFinding);
  return [...identifying, ...supporting];
}

const SNIPPET_MARGIN = 80;

/** Finds the identifiers the user entered that are visible on the page. Empty details never match. */
export function matchProfileInHtml(
  html: string,
  profile: ProtectedProfile,
  _broker: DataBroker,
): { matchedFields: string[]; matchedPreview: Record<string, string>; snippet: string } {
  const text = visibleText(html);
  return describe(text, findProfile(text, profile));
}

function describe(text: string, findings: Finding[]) {
  const [first] = findings;
  return {
    matchedFields: findings.map(({ field }) => field),
    matchedPreview: Object.fromEntries(findings.map(({ field, preview }) => [field, preview])),
    snippet: first ? text.slice(Math.max(0, first.index - SNIPPET_MARGIN), first.index + SNIPPET_MARGIN).trim() : '',
  };
}

// ---------------------------------------------------------------- Checking one broker

const NO_RESULTS =
  /\b(?:no|0|zero) (?:\w+ )?(?:results?|records?|matches|listings?|people|profiles?)\b|\b(?:could not|couldn't|unable to|did not|didn't|cannot|can't) find\b|\b(?:did not|didn't) match\b|\bnothing found\b/i;
/** How often a page may repeat the search terms while saying that it found nothing. */
const MAX_ECHOES = 3;

const SEARCHED_FIELDS: Record<LookupKind, string[]> = {
  name: ['Full Name'],
  phone: ['Phone Number'],
  email: ['Email Address'],
  address: ['Current Address', 'Past Addresses', 'City & State'],
};
const KIND_NOUNS: Record<LookupKind, string> = {
  name: 'name',
  phone: 'phone number',
  email: 'email address',
  address: 'address',
};

const NEEDS_SCRIPTS = /enable javascript|javascript is (?:disabled|required)|requires javascript/i;
/** Below this many characters a page that asks for JavaScript has not shown its content. */
const MIN_RENDERED_TEXT = 300;

/** Reads at most `maxBytes`, however long the response is. */
export async function readBody(response: Response, maxBytes = MAX_BODY_BYTES): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let remaining = maxBytes;
  while (remaining > 0) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    text += decoder.decode(value.subarray(0, remaining), { stream: true });
    remaining -= value.byteLength;
  }
  await reader.cancel().catch(() => {});
  return text;
}

function describeFailure(error: unknown, domain: string, timeoutMs: number): string {
  const { name, cause } = error as { name?: string; cause?: { code?: string } };
  if (name === 'TimeoutError' || name === 'AbortError') {
    return `${domain} did not answer within ${Math.round(timeoutMs / 1000)} seconds`;
  }
  return `Could not connect to ${domain}${cause?.code ? ` (${cause.code})` : ''}`;
}

/** True when the site answered a search with its home page, so nothing was searched. */
function wentHome(response: Response, requested: string): boolean {
  if (!response.redirected || !URL.canParse(response.url)) return false;
  const { pathname, search } = new URL(response.url);
  return pathname === '/' && !search && new URL(requested).pathname !== '/';
}

/** Searches one broker's live site for the profile. Never throws: a failure is an outcome like any other. */
export async function checkBrokerLive(
  broker: DataBroker,
  profile: ProtectedProfile,
  { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS }: LiveCheckOptions = {},
): Promise<LiveCheckResult> {
  const { lookupUrl, optOutUrl } = getBrokerLinks(broker, profile);
  if (!broker.hasPublicSearch) {
    return {
      brokerId: broker.id,
      outcome: 'no_public_search',
      checkedUrl: optOutUrl,
      note: 'No public search index — submit an opt-out or suppression request directly if you want to opt out.',
    };
  }

  const search = findProfileSearch(broker, profile);
  if (!search || (search.kind === 'name' && !namePattern(search.value))) {
    // Its home page would load, but says nothing about whether the user is listed.
    return {
      brokerId: broker.id,
      outcome: 'no_public_search',
      checkedUrl: lookupUrl,
      note: 'Cannot be searched automatically with the details in your profile — search it yourself in the built-in browser.',
    };
  }

  const checkedUrl = search.url;
  const result = (outcome: LiveCheckOutcome, note: string, httpStatus?: number): LiveCheckResult => ({
    brokerId: broker.id,
    outcome,
    checkedUrl,
    note,
    httpStatus,
  });

  try {
    const response = await fetchImpl(checkedUrl, {
      redirect: 'follow',
      headers: REQUEST_HEADERS,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const { status } = response;
    const html = await readBody(response);
    const text = visibleText(html);
    const findings = findProfile(text, profile);

    // Before the bot check, because parking pages often have one too. An advert on a page that lists the user is no
    // reason to miss the listing, so what the page says counts only when it shows nothing about them.
    const finalUrl = response.url || checkedUrl;
    const parked = detectParkedOrForSale(finalUrl, findings.length ? undefined : text);
    if (parked.isParked) {
      const defunctReason = parkedDefunctReason(broker.domain, checkedUrl, parked.host);
      return {
        ...result(
          'unreachable',
          `Domain appears parked or for sale (${parked.host ?? broker.domain}) — the broker may be defunct`,
          status,
        ),
        ...(defunctReason && { defunctReason }),
      };
    }

    const challenge = detectBotChallenge(status, html, response.headers);
    if (challenge) return result('blocked_bot_check', challenge, status);
    if (!response.ok) {
      return result('unreachable', `The search page did not load (HTTP ${status}) — check the site yourself`, status);
    }
    if (wentHome(response, checkedUrl)) {
      return result('unreachable', 'The site sent the search to its home page — search it yourself', status);
    }

    const searched = SEARCHED_FIELDS[search.kind];
    const isOnlySearched = findings.every(({ field }) => searched.includes(field));
    const isEcho = isOnlySearched && NO_RESULTS.test(text) && findings.every(({ count }) => count <= MAX_ECHOES);

    if (findings.length && !isEcho) {
      const found = describe(text, findings);
      const caution = isOnlySearched
        ? ` Only the ${KIND_NOUNS[search.kind]} that was searched for matched, so open the page to confirm that it is you.`
        : '';
      return {
        ...result('exposed', `Live page shows your ${found.matchedFields.join(', ')}.${caution}`, status),
        ...found,
      };
    }
    if (!text || (text.length < MIN_RENDERED_TEXT && NEEDS_SCRIPTS.test(html))) {
      return result('unreachable', 'The page shows its results only in a browser — check the site yourself', status);
    }
    return result('clear', 'Live page loaded cleanly with no match found for your entered profile identifiers.', status);
  } catch (error) {
    const defunctReason = await dnsDefunctReason(error, broker.domain, { fetchImpl, timeoutMs });
    return {
      ...result('unreachable', `${describeFailure(error, broker.domain, timeoutMs)} — check the site yourself`),
      ...(defunctReason && { defunctReason }),
    };
  }
}

// ---------------------------------------------------------------- Checking many

/** Checks the brokers a few at a time. The results are in the order of `brokers`. */
export async function runLiveScanBatch(
  brokers: DataBroker[],
  profile: ProtectedProfile,
  { concurrency = DEFAULT_CONCURRENCY, onProgress, ...options }: LiveScanOptions = {},
): Promise<LiveCheckResult[]> {
  let completed = 0;
  return mapConcurrent(brokers, concurrency, async (broker) => {
    const result = await checkBrokerLive(broker, profile, options);
    onProgress?.({ completed: ++completed, total: brokers.length, brokerName: broker.name, outcome: result.outcome });
    return result;
  });
}
