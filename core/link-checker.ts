/**
 * Checks whether opt-out links still work and still lead to the broker, with one plain page request each. A page that
 * only lets people in is reported as such; bot checks and CAPTCHAs are never bypassed. Nothing about the user is sent.
 */
import type { DataBroker, LinkCheckResult } from '../shared/types';
import { getBrokerLinks } from './catalog';
import { checkDomainTrust, detectParkedOrForSale, rootDomain } from './domain-trust';
import {
  DEFAULT_CONCURRENCY,
  DEFAULT_TIMEOUT_MS,
  type LiveCheckOptions,
  REQUEST_HEADERS,
  detectBotChallenge,
  dnsDefunctReason,
  parkedDefunctReason,
  readBody,
  visibleText,
} from './live-scanner';
import { mapConcurrent } from './util';

/** Enough to recognize a bot check, which comes near the top of a page. */
const MAX_BODY_BYTES = 128 * 1024;

/** The address as a request would use it. The fragment stays in the browser. */
const requestUrl = (url: string): string => {
  if (!URL.canParse(url)) return url;
  const parsed = new URL(url);
  parsed.hash = '';
  return parsed.href;
};

/** The warning for a link that ended up on somebody else's site, or undefined when it did not. */
export function untrustedRedirectWarning(brokerDomain: string, from: string, to: string): string | undefined {
  // A link that points to a foreign domain in the first place is what `domainTrust` in the broker's details is for.
  if (rootDomain(from) === rootDomain(to)) return undefined;
  const { trusted, urlHost } = checkDomainTrust(brokerDomain, { url: to });
  return trusted ? undefined : `Opt-out URL redirected to an untrusted external domain (${urlHost ?? 'unreadable address'})`;
}

/** The warning for a link whose domain appears to be parked or for sale, or undefined when it does not. */
function parkedWarning(finalUrl: string, body: string): string | undefined {
  // The host alone settles it, whatever the page there says.
  const { isParked, host } = detectParkedOrForSale(finalUrl);
  if (isParked) return `Redirected to domain-for-sale / parked host (${host}) — broker may be defunct`;
  const { reason } = detectParkedOrForSale(finalUrl, visibleText(body));
  return reason && `Domain appears parked or for sale (${host ?? 'unreadable address'}) — broker may be defunct. ${reason}`;
}

function classify(status: number, body: string, headers: Headers, isRedirected: boolean): LinkCheckResult['linkStatus'] {
  // The page is gone, even if the error page has a CAPTCHA somewhere.
  if (status === 404 || status === 410) return 'broken';
  // A server error counts as a bot check only if the page says so.
  if (detectBotChallenge(status >= 500 ? 200 : status, body, headers)) return 'bot_blocked';
  if (status < 200 || status > 299) return 'broken';
  return isRedirected ? 'redirect' : 'ok';
}

/** Opens a broker's opt-out link. Never throws: a failure is a result like any other. */
export async function checkOptOutLink(
  broker: DataBroker,
  { fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS }: LiveCheckOptions = {},
): Promise<LinkCheckResult> {
  const url = getBrokerLinks(broker).optOutUrl;
  const checked = { brokerId: broker.id, brokerName: broker.name, url };
  try {
    const response = await fetchImpl(url, {
      redirect: 'follow',
      headers: REQUEST_HEADERS,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const { status, headers } = response;
    const linkFinalUrl = response.url || url;
    const body = await readBody(response, MAX_BODY_BYTES);
    const parked = parkedWarning(linkFinalUrl, body);
    const defunctReason = parked && parkedDefunctReason(broker.domain, url, detectParkedOrForSale(linkFinalUrl).host);
    const linkRedirectWarning = parked ?? untrustedRedirectWarning(broker.domain, url, linkFinalUrl);
    return {
      ...checked,
      // Where the link leads matters most, whatever the other site answers.
      linkStatus: parked
        ? 'broken'
        : linkRedirectWarning
          ? 'redirect'
          : classify(status, body, headers, requestUrl(linkFinalUrl) !== requestUrl(url)),
      linkHttpStatus: status,
      linkFinalUrl,
      ...(linkRedirectWarning && { linkRedirectWarning }),
      ...(defunctReason && { defunctReason }),
    };
  } catch (error) {
    const defunctReason = await dnsDefunctReason(error, broker.domain, { fetchImpl, timeoutMs });
    return { ...checked, linkStatus: 'unreachable', ...(defunctReason && { defunctReason }) };
  }
}

/** Checks the brokers a few at a time. The results are in the order of `brokers`. */
export const checkOptOutLinkBatch = (
  brokers: DataBroker[],
  options: LiveCheckOptions & { concurrency?: number } = {},
): Promise<LinkCheckResult[]> =>
  mapConcurrent(brokers, options.concurrency ?? DEFAULT_CONCURRENCY, (broker) => checkOptOutLink(broker, options));
