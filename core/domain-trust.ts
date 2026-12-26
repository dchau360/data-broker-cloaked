/**
 * Tells whether an opt-out link or address belongs to the broker it is listed for. Registry data is third-party
 * text: a planted or outdated entry could send a request, and the details in it, to somebody else. Pure, and
 * without Node APIs, so that the interface can check an address while it is typed.
 */
import type { DomainTrustResult } from '../shared/types';

/**
 * Domains that legitimately take opt-outs for other companies. Compared by root domain, so subdomains are covered.
 * Keep this short: anyone who controls a page on a listed domain is trusted for every broker.
 */
export const AUDITED_PARENT_PORTALS: readonly string[] = [
  // Shared suppression center of Intelius, TruthFinder, Instant Checkmate and US Search.
  'peopleconnect.us',
  // Privacy request platforms that companies rent.
  'onetrust.com',
  'trustarc.com',
  'securiti.ai',
  'datasubject.com',
  // Data companies that take requests for their subsidiaries and brands.
  'lexisnexis.com',
  'transunion.com',
  'equifax.com',
  'experian.com',
  'dnb.com',
  'myprivacy.dnb.com',
  'acxiom.com',
  'epsilon.com',
  'liveramp.com',
  'oracle.com',
  // Privacy service (DeleteMe, Blur).
  'abine.com',
];

/** Second-level labels under which countries register names, as in `example.co.uk`. */
const SECOND_LEVEL = new Set(['ac', 'co', 'com', 'edu', 'gov', 'ltd', 'me', 'ne', 'net', 'nhs', 'or', 'org', 'plc', 'sch']);

/** Hosts where anyone can get a subdomain, so two sites on one of them are not related. */
const SHARED_HOSTS = new Set([
  'us.com', 'uk.com', 'eu.com', 'github.io', 'gitlab.io', 'pages.dev', 'workers.dev', 'netlify.app', 'vercel.app',
  'web.app', 'firebaseapp.com', 'herokuapp.com', 'azurewebsites.net', 'cloudfront.net', 'amazonaws.com',
  'blogspot.com', 'wordpress.com', 'wixsite.com', 'weebly.com', 'myshopify.com', 'webflow.io', 'hsforms.com',
  'salesforce-sites.com', 'atlassian.net', 'zendesk.com',
]);

/** The bare host name, in the form a browser would use, so that look-alike letters show up as `xn--…`. */
function hostOf(hostOrEmail: string): string {
  const value = hostOrEmail.trim();
  const isUrl = /^[a-z][a-z\d+.-]*:\/\//i.test(value);
  // In a URL, what comes before the @ is a user name that can be made to look like a host. The parser drops it.
  const host = isUrl ? value : `https://${value.split(/[/?#\\]/, 1)[0]!.split('@').at(-1)}`;
  if (!URL.canParse(host)) return '';
  return new URL(host).hostname.toLowerCase().replace(/\.$/, '');
}

/** The domain that somebody registered: `example.co.uk` for `privacy@mail.example.co.uk`. Empty if there is none. */
export function rootDomain(hostOrEmail: string): string {
  const host = hostOf(hostOrEmail);
  // An IP address has no root, and comparing its last two numbers would say nothing.
  if (/^[\d.]+$/.test(host) || host.startsWith('[')) return host;
  const labels = host.split('.');
  const [second = '', top = ''] = labels.slice(-2);
  const isSharedSuffix = SHARED_HOSTS.has(`${second}.${top}`) || (top.length === 2 && SECOND_LEVEL.has(second));
  return labels.slice(isSharedSuffix ? -3 : -2).join('.');
}

const PORTAL_ROOTS = new Set(AUDITED_PARENT_PORTALS.map(rootDomain));

/** Compares the link and the address, where given, with the broker's own domain and the audited portals. */
export function checkDomainTrust(brokerDomain: string, target: { url?: string; email?: string }): DomainTrustResult {
  const brokerRoot = rootDomain(brokerDomain);
  const isOwn = (root: string) => root !== '' && root === brokerRoot;
  const isPortal = (root: string) => PORTAL_ROOTS.has(root);
  const isForeign = (root: string | undefined) => root !== undefined && !isOwn(root) && !isPortal(root);

  const urlRoot = target.url ? rootDomain(target.url) : undefined;
  const emailRoot = target.email ? rootDomain(target.email) : undefined;
  const urlHost = target.url ? hostOf(target.url) || undefined : undefined;
  const emailDomain = target.email ? hostOf(target.email) || undefined : undefined;
  const urlMismatch = isForeign(urlRoot);
  const emailMismatch = isForeign(emailRoot);
  const matchedPortal = [urlRoot, emailRoot].find((root) => root !== undefined && !isOwn(root) && isPortal(root));

  const mismatches = [
    urlMismatch && `the opt-out link goes to ${urlHost ?? 'an address that cannot be read'}`,
    emailMismatch && `the email address is at ${emailDomain ?? 'a domain that cannot be read'}`,
  ].filter(Boolean);
  return {
    trusted: !urlMismatch && !emailMismatch,
    urlMismatch,
    emailMismatch,
    ...(urlHost && { urlHost }),
    ...(emailDomain && { emailDomain }),
    ...(matchedPortal && { matchedPortal }),
    ...(mismatches.length && {
      warning: `This broker is ${brokerRoot || brokerDomain}, but ${mismatches.join(' and ')}. That is neither its own domain nor an audited privacy portal. Check the broker’s privacy policy before you send anything there.`,
    }),
  };
}

// ---------------------------------------------------------------- Parked & for-sale domains

/** Marketplaces and parking services that a domain leads to once nobody runs a site on it. Subdomains are covered. */
const PARKING_HOSTS: readonly string[] = [
  'forsale.godaddy.com',
  'dan.com',
  'afternic.com',
  'sedo.com',
  'sedoparking.com',
  'hugedomains.com',
  'bodis.com',
  'parkingcrew.net',
  'domainmarket.com',
  'buydomains.com',
  'sav.com',
  'undeveloped.com',
  'squadhelp.com',
  'atom.com',
  'brandbucket.com',
  'parklogic.com',
  'above.com',
  'domainagents.com',
  'escrow.com',
];
/** GoDaddy also hosts ordinary sites and its own pages, so only these paths count there. */
const GODADDY_SALE_PATH = /^\/(?:forsale|domainsearch)(?:\/|$)/i;

const PARKING_PHRASES: readonly string[] = [
  'this domain is for sale',
  'domain name is for sale',
  'buy this domain',
  'inquire about this domain',
  'domain has expired',
];

const isHostOrSubdomain = (host: string, domain: string): boolean => host === domain || host.endsWith(`.${domain}`);

function pathOf(urlOrHost: string): string {
  const value = urlOrHost.trim();
  const url = /^[a-z][a-z\d+.-]*:\/\//i.test(value) ? value : `https://${value}`;
  return URL.canParse(url) ? new URL(url).pathname : '';
}

export interface ParkedDomainResult {
  isParked: boolean;
  host?: string;
  /** Set when `isParked` is true. */
  reason?: string;
}

/**
 * Tells whether an address is a domain marketplace or parking service or, given the text of its page, whether the
 * page says that its domain is for sale or has expired.
 */
export function detectParkedOrForSale(urlOrHost: string, bodyText?: string): ParkedDomainResult {
  const host = hostOf(urlOrHost) || undefined;
  const result = (reason?: string): ParkedDomainResult => ({
    isParked: reason !== undefined,
    ...(host && { host }),
    ...(reason && { reason }),
  });
  if (host) {
    const isListed = PARKING_HOSTS.some((domain) => isHostOrSubdomain(host, domain));
    const isGoDaddySale = isHostOrSubdomain(host, 'godaddy.com') && GODADDY_SALE_PATH.test(pathOf(urlOrHost));
    if (isListed || isGoDaddySale) return result(`${host} is a domain-for-sale or parking host`);
  }
  const text = bodyText?.toLowerCase().replace(/\s+/g, ' ');
  const phrase = text && PARKING_PHRASES.find((words) => text.includes(words));
  return result(phrase ? `The page says “${phrase}”` : undefined);
}

/**
 * Whether personal details may be entered into the page at `url` without the user asking for it: only over a secure
 * connection, never on a parked domain and, if `strictDomainMatch` is on, only at the broker's own domain or an
 * audited portal.
 */
export function mayAutoFill(brokerDomain: string, url: string, strictDomainMatch: boolean): boolean {
  if (!URL.canParse(url) || new URL(url).protocol !== 'https:' || detectParkedOrForSale(url).isParked) return false;
  return !strictDomainMatch || checkDomainTrust(brokerDomain, { url }).trusted;
}

/** What to tell the user while the page at `url` is a domain-for-sale or parking page. Undefined for any other page. */
export function parkedPageWarning(url: string): string | undefined {
  const { isParked, host } = detectParkedOrForSale(url);
  return isParked ? `This URL redirected to a domain-for-sale / parked page (${host}).` : undefined;
}
