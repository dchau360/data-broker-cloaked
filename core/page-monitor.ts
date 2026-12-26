/**
 * Notices when an opt-out page changes, so that the user can review the steps again. One plain page request each:
 * nothing is submitted, nothing about the user is sent, and bot checks are never bypassed. Pages that build their
 * form with JavaScript are compared by what the server sends.
 */
import { createHash } from 'node:crypto';
import type { DataBroker, OptOutSnapshot, PageChangeKind } from '../shared/types';
import { getBrokerLinks } from './catalog';
import { untrustedRedirectWarning } from './link-checker';
import {
  DEFAULT_CONCURRENCY,
  DEFAULT_TIMEOUT_MS,
  type LiveCheckOptions,
  REQUEST_HEADERS,
  detectBotChallenge,
  readBody,
  visibleText,
} from './live-scanner';
import { mapConcurrent } from './util';

// ---------------------------------------------------------------- Reading a page

const CAPTCHA =
  /g-recaptcha|recaptcha\/(?:api|enterprise)|h-captcha|hcaptcha\.com|cf-turnstile|challenges\.cloudflare\.com\/turnstile|data-sitekey/i;

/** Nothing that the user fills in. */
const SKIPPED_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);
/** Plumbing of the site's framework. */
const NOISE = /csrf|token|nonce|captcha|honeypot|^_|viewstate|eventvalidation/i;
/** Names that form builders make up on each visit. */
const GENERATED = /\d{4,}|^(?=.*\d)[\w-]{25,}$/;
const MAX_FIELDS = 200;
const MAX_NAME_LENGTH = 60;

function readAttributes(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  for (const [, name, double, single, bare] of tag.matchAll(
    /(?<![\w:-])([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g,
  )) {
    attributes[name!.toLowerCase()] ??= (double ?? single ?? bare ?? '').trim();
  }
  return attributes;
}

/** The fields a visitor can fill in, as sorted `name:type` signatures, with `#id` where the id says more. */
export function extractFormFields(html: string): string[] {
  const markup = html
    .replace(/<!--[\s\S]*?(?:-->|$)/g, ' ')
    .replace(/<(script|style|noscript|template)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, ' ');
  const fields: string[] = [];
  for (const [, tag, rest] of markup.matchAll(/<(input|select|textarea)\b([^>]*)(?:>|$)/gi)) {
    const { type, name = '', id = '' } = readAttributes(rest!);
    const kind = tag!.toLowerCase() === 'input' ? (type || 'text').toLowerCase() : tag!.toLowerCase();
    const label = name || id;
    if (SKIPPED_TYPES.has(kind) || NOISE.test(label)) continue;
    const clean = (value: string) => (GENERATED.test(value) ? '*' : value.slice(0, MAX_NAME_LENGTH));
    const suffix = name && id && id !== name && !GENERATED.test(id) ? `#${clean(id)}` : '';
    fields.push(`${label ? clean(label) : '*'}:${kind.slice(0, MAX_NAME_LENGTH)}${suffix}`);
  }
  return fields.sort().slice(0, MAX_FIELDS);
}

/** A page with less text than this, and no form, has nothing on it but its bot check. */
const MIN_PAGE_TEXT = 1500;

/** Turns a response into a snapshot. A CAPTCHA inside an ordinary opt-out form does not count as being blocked. */
export function takeSnapshot(finalUrl: string, httpStatus: number, html: string, headers?: Headers): OptOutSnapshot {
  const text = visibleText(html);
  const formFields = extractFormFields(html);
  const isOk = httpStatus >= 200 && httpStatus <= 299;
  const isGone = httpStatus === 404 || httpStatus === 410;
  const showsPage =
    isOk && headers?.get('cf-mitigated') !== 'challenge' && (formFields.length > 0 || text.length >= MIN_PAGE_TEXT);
  return {
    finalUrl,
    httpStatus,
    textHash: createHash('sha256').update(text).digest('hex'),
    formFields,
    hasCaptcha: CAPTCHA.test(html),
    botBlocked: !showsPage && !isGone && detectBotChallenge(httpStatus, html, headers) !== null,
  };
}

/** Opens a broker's opt-out page. Never throws: without an answer, the snapshot has no `httpStatus`. */
export async function captureOptOutPage(
  broker: DataBroker,
  { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS }: LiveCheckOptions = {},
): Promise<{ broker: DataBroker; url: string; snapshot: OptOutSnapshot }> {
  const url = getBrokerLinks(broker).optOutUrl;
  try {
    const response = await fetchImpl(url, {
      redirect: 'follow',
      headers: REQUEST_HEADERS,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const html = await readBody(response);
    return { broker, url, snapshot: takeSnapshot(response.url || url, response.status, html, response.headers) };
  } catch {
    const snapshot = { finalUrl: url, textHash: '', formFields: [], hasCaptcha: false, botBlocked: false };
    return { broker, url, snapshot };
  }
}

/** Opens the pages a few at a time. The results are in the order of `brokers`. */
export const captureOptOutPageBatch = (
  brokers: DataBroker[],
  options: LiveCheckOptions & { concurrency?: number } = {},
) => mapConcurrent(brokers, options.concurrency ?? DEFAULT_CONCURRENCY, (broker) => captureOptOutPage(broker, options));

// ---------------------------------------------------------------- Comparing

/** False for an error, a bot check or no answer at all. Comparing one of those would report a change that is none. */
export const isComparable = ({ httpStatus, botBlocked }: OptOutSnapshot): boolean =>
  !botBlocked && httpStatus !== undefined && httpStatus >= 200 && httpStatus <= 299;

/** Without the query, which often holds a session id. */
const pageOf = (url: string): string => {
  if (!URL.canParse(url)) return url;
  const { origin, pathname } = new URL(url);
  return `${origin}${pathname.replace(/\/$/, '')}`;
};

/** What is in `a` more often than in `b`. */
function without(a: string[], b: string[]): string[] {
  const rest = [...b];
  return a.filter((item) => {
    const index = rest.indexOf(item);
    if (index !== -1) rest.splice(index, 1);
    return index === -1;
  });
}

const MAX_LISTED = 8;
const listed = (fields: string[]): string =>
  fields.length > MAX_LISTED
    ? `${fields.slice(0, MAX_LISTED).join(', ')} and ${fields.length - MAX_LISTED} more`
    : fields.join(', ');

/** Describes how a page differs from the last time it could be read. Both snapshots must be comparable. */
export function compareSnapshots(
  brokerDomain: string,
  before: OptOutSnapshot,
  after: OptOutSnapshot,
): { changeKinds: PageChangeKind[]; changes: string[] } {
  const found: [PageChangeKind, string][] = [];
  if (pageOf(before.finalUrl) !== pageOf(after.finalUrl)) {
    const isUntrusted = untrustedRedirectWarning(brokerDomain, before.finalUrl, after.finalUrl) !== undefined;
    found.push([
      'redirect_changed',
      `Now leads to ${pageOf(after.finalUrl)}${isUntrusted ? ', an untrusted external domain,' : ''} instead of ${pageOf(before.finalUrl)}`,
    ]);
  }
  const added = without(after.formFields, before.formFields);
  const removed = without(before.formFields, after.formFields);
  if (added.length || removed.length) {
    const parts = [added.length && `added ${listed(added)}`, removed.length && `removed ${listed(removed)}`];
    found.push(['form_fields_changed', `Form fields changed: ${parts.filter(Boolean).join('; ')}`]);
  }
  if (before.hasCaptcha !== after.hasCaptcha) {
    found.push(['captcha_changed', after.hasCaptcha ? 'A CAPTCHA was added' : 'The CAPTCHA was removed']);
  }
  if (before.textHash !== after.textHash) found.push(['page_text_changed', 'The text of the page changed']);
  return { changeKinds: found.map(([kind]) => kind), changes: found.map(([, change]) => change) };
}
