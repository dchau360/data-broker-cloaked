import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getKnownOptOutUrl } from '../core/catalog';
import { editorialDefaults, isCaDropEligible } from '../core/editorial';
import { untrustedRedirectWarning } from '../core/link-checker';
import { compareSnapshots, extractFormFields, isComparable, takeSnapshot } from '../core/page-monitor';
import {
  REGISTRY_MANIFEST_URL,
  REGISTRY_RAW_URL,
  RegistryIntegrityError,
  loadBundledRegistry,
  mapRegistryBroker,
  registryContentHash,
  verifyRegistry,
} from '../core/registry-sync';
import { ValidationError } from '../core/schemas';
import { CloakedService, NotFoundError } from '../core/service';
import { REGISTRY_SNAPSHOT_COUNT } from '../shared/registry';
import type { DataBroker, LinkCheckResult, PageMonitorResult } from '../shared/types';
import { removeV6, statusWithoutV6, withoutV6 } from './fixtures/downgrade';
import { serveRegistry } from './fixtures/fake-registry';
import { type FakeSites, fakeSites, page } from './fixtures/fake-sites';

const DAY_MS = 86_400_000;
const START = Date.parse('2026-03-10T12:00:00.000Z');
const iso = (days = 0) => new Date(START + days * DAY_MS).toISOString();

const RAW = {
  id: 'example-com',
  name: 'Example People',
  domain: 'example.com',
  category: 'people_search',
  people_search: true,
  priority: 'crucial',
  tier: 'assisted',
  method: 'form',
  opt_out_url: 'https://example.com/opt-out',
  opt_out_email: 'privacy@example.com',
  captcha: false,
  id_required: false,
  phone_required: false,
  charges_fee: false,
  required_fields: ['full_name', 'email'],
  legal_basis: ['ccpa'],
  readd_days: 45,
  last_verified: '2026-01-03',
  link_status: 'live',
  notes: 'A short note.',
  instructions_md: '1. Open the form.\n2. Submit it.',
};
const ID = 'brk_example.com';
const PAGE_URL = RAW.opt_out_url;

/** The response of a site at `url`, which is where a redirect ends up. A plain `Response` cannot be given one. */
const at = (url: string, response: Response): Response => Object.defineProperty(response, 'url', { value: url });

let clock: number;
let sites: FakeSites;
let service: CloakedService;

const create = (options: ConstructorParameters<typeof CloakedService>[0] = {}) =>
  new CloakedService({ dbPath: ':memory:', now: () => new Date(clock), fetchImpl: sites.fetchImpl, ...options });
const broker = (id = ID): DataBroker => service.getBrokerDetail(id).broker;
const eventsOf = (type: string, id = ID) => service.getBrokerDetail(id).events.filter((e) => e.eventType === type);
/** Imports these entries as if they came from GitHub. Any other request fails until a test says what it gets. */
async function sync(...entries: Record<string, unknown>[]) {
  sites.respond = serveRegistry(...entries.map((entry) => ({ ...RAW, ...entry })));
  const result = await service.syncBrokerRegistry();
  sites.requests.length = 0;
  sites.respond = refuse;
  return result;
}
const refuse = (url: string): Response => {
  throw new Error(`Unexpected request to ${url}`);
};

beforeEach(() => {
  clock = START;
  sites = fakeSites();
  sites.respond = refuse;
  service = create();
});
afterEach(() => service.close());

// ---------------------------------------------------------------- 1. Manifest

describe('manifest SHA-256 verification', () => {
  const EXPECTED = {
    datasetVersion: '0.1.19',
    contentHash: 'sha256:a6efd216e17548e4bda233521e232d4b40a385c74e16259a8838e32bb948be13',
    hashVerified: true,
    authoredCount: 596,
    backlogCount: 97,
    unverifiedCount: 560,
  };

  it('verifies the bundled snapshot', async () => {
    const { dataset, brokers } = await loadBundledRegistry();
    expect(dataset).toEqual(EXPECTED);
    expect(dataset.authoredCount).toBe(REGISTRY_SNAPSHOT_COUNT);
    // What the manifest counts as unverified are the entries without a date.
    expect(brokers.filter((b) => !b.lastVerifiedAt)).toHaveLength(EXPECTED.unverifiedCount);
  });

  it('records the edition with the sync, shows it in the preview, and forgets it on a reset', async () => {
    expect(await service.previewRegistrySync({ source: 'bundled' })).toMatchObject(EXPECTED);
    expect(service.getRegistrySyncStatus()).toMatchObject({ datasetVersion: null, hashVerified: false });
    expect(await service.syncBrokerRegistry({ source: 'bundled' })).toMatchObject(EXPECTED);
    expect(service.getRegistrySyncStatus()).toMatchObject(EXPECTED);
    expect(sites.requests).toEqual([]);
    service.resetToFresh();
    expect(service.getRegistrySyncStatus()).toMatchObject({ datasetVersion: null, contentHash: null, hashVerified: false });
  });

  it('hashes the entries whatever their order and their keys’ order, without the verification date', () => {
    const other = { ...RAW, id: 'other', domain: 'other.example' };
    const reversed = Object.fromEntries(Object.entries(RAW).reverse());
    const hash = registryContentHash([RAW, other]);
    expect(hash).toMatch(/^sha256:[\da-f]{64}$/);
    expect(registryContentHash([other, reversed])).toBe(hash);
    expect(registryContentHash([{ ...RAW, last_verified: null }, other])).toBe(hash);
    expect(registryContentHash([{ ...RAW, opt_out_url: 'https://evil.example/' }, other])).not.toBe(hash);
  });

  /** Serves a registry whose entries or manifest were changed after they were hashed. */
  const serveTampered = (change: { brokers?: unknown[]; manifest?: Record<string, unknown> }) => async (url: string) => {
    const json = (await serveRegistry(RAW)(url).json()) as Record<string, unknown>;
    if (url === REGISTRY_MANIFEST_URL) return Response.json({ ...json, ...change.manifest });
    return Response.json({ ...json, ...(change.brokers && { brokers: change.brokers }) });
  };

  it.each<[string, Parameters<typeof serveTampered>[0], RegExp]>([
    [
      'an entry was tampered with',
      { brokers: [{ ...RAW, opt_out_url: 'https://evil.example/collect' }] },
      /does not match the published hash/,
    ],
    ['an entry was added', { brokers: [RAW, { ...RAW, id: 'x', domain: 'x.example' }] }, /does not match the published hash/],
    ['the manifest has another hash', { manifest: { content_hash: `sha256:${'0'.repeat(64)}` } }, /another version of the data/],
    ['the manifest has no hash', { manifest: { content_hash: undefined } }, /content hash is missing/],
  ])('refuses the whole registry when %s', async (_case, change, reason) => {
    const before = service.listBrokers();
    sites.respond = serveTampered(change);
    for (const run of [() => service.syncBrokerRegistry(), () => service.previewRegistrySync()]) {
      const error: unknown = await run().catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RegistryIntegrityError);
      expect((error as Error).message).toMatch(reason);
      expect((error as Error).message).toContain('Nothing was imported');
    }
    // No quiet fallback either: the user should know.
    expect(service.listBrokers()).toEqual(before);
    expect(service.getRegistrySyncStatus()).toMatchObject({ lastSyncedAt: null, hashVerified: false });
  });

  it('refuses a tampered copy of the real data', async () => {
    const [{ default: payload }, { default: manifest }] = await Promise.all([
      import('../core/data/github-registry.json'),
      import('../core/data/github-manifest.json'),
    ]);
    const [first, ...rest] = payload.brokers as Record<string, unknown>[];
    const tampered = { ...payload, brokers: [{ ...first, opt_out_url: 'https://evil.example/' }, ...rest] };
    expect(verifyRegistry(payload, manifest)).toEqual(EXPECTED);
    expect(() => verifyRegistry(tampered, manifest)).toThrow(RegistryIntegrityError);
  });

  it.each<[string, (url: string) => Response | Promise<Response>]>([
    ['the network is down', () => Promise.reject(new TypeError('fetch failed'))],
    [
      'only the manifest is missing',
      (url) => (url === REGISTRY_MANIFEST_URL ? new Response('', { status: 404 }) : serveRegistry(RAW)(url)),
    ],
  ])('falls back to the verified bundled copy when %s', async (_case, respond) => {
    sites.respond = respond;
    const result = await service.syncBrokerRegistry({ source: 'github' });
    expect(sites.requests).toEqual([REGISTRY_RAW_URL, REGISTRY_MANIFEST_URL]);
    expect(result).toMatchObject({ ...EXPECTED, source: 'bundled', usedFallback: true });
    expect(service.getRegistrySyncStatus()).toMatchObject({ ...EXPECTED, usedFallback: true });
  });
});

// ---------------------------------------------------------------- 2. Links

describe('link checker', () => {
  const check = async (response: Response | Promise<Response>): Promise<LinkCheckResult> => {
    sites.respond = () => response;
    const { results } = await service.checkOptOutLinks({ brokerIds: [ID] });
    return results[0]!;
  };
  beforeEach(() => sync({}));

  it.each<[string, () => Response, string, number]>([
    ['a working page', () => page('<form><input name="email"></form>'), 'ok', 200],
    ['a missing page', () => page('Not found', { status: 404 }), 'broken', 404],
    ['a missing page with a CAPTCHA on it', () => page('<div class="g-recaptcha"></div>', { status: 404 }), 'broken', 404],
    ['a plain server error', () => page('Service unavailable', { status: 503 }), 'broken', 503],
    ['a Cloudflare check', () => page('<title>Just a moment...</title>', { status: 503 }), 'bot_blocked', 503],
    ['a Cloudflare header', () => page('', { status: 403, headers: { 'cf-mitigated': 'challenge' } }), 'bot_blocked', 403],
    ['a reCAPTCHA wall', () => page('<div class="g-recaptcha"></div>', { status: 403 }), 'bot_blocked', 403],
    ['a plain refusal', () => page('Forbidden', { status: 403 }), 'bot_blocked', 403],
  ])('recognizes %s', async (_case, respond, linkStatus, linkHttpStatus) => {
    const result = await check(respond());
    expect(result).toMatchObject({ brokerId: ID, url: PAGE_URL, linkStatus, linkHttpStatus });
    expect(result.linkRedirectWarning).toBeUndefined();
    expect(broker()).toMatchObject({ linkStatus, linkHttpStatus, linkCheckedAt: iso() });
  });

  it('reports a site that does not answer, and drops what an earlier check found', async () => {
    await check(at('https://evil.example/', page('Hi')));
    expect(await check(Promise.reject(new TypeError('fetch failed')))).toMatchObject({ linkStatus: 'unreachable' });
    expect(broker()).toMatchObject({ linkStatus: 'unreachable', linkCheckedAt: iso() });
    for (const key of ['linkHttpStatus', 'linkFinalUrl', 'linkRedirectWarning'] as const) expect(broker()[key]).toBeUndefined();
  });

  it.each(['https://example.com/privacy/remove-me', 'https://privacy.example.com/', 'https://example.my.onetrust.com/webform'])(
    'reports a redirect to %s without a warning',
    async (finalUrl) => {
      const result = await check(at(finalUrl, page('Opt out here')));
      expect(result).toMatchObject({ linkStatus: 'redirect', linkFinalUrl: finalUrl });
      expect(result.linkRedirectWarning).toBeUndefined();
      expect(broker()).toMatchObject({ linkStatus: 'redirect', linkFinalUrl: finalUrl });
    },
  );

  it('takes the same address for the same page', async () => {
    expect(await check(at(`${PAGE_URL}#form`, page('Opt out')))).toMatchObject({ linkStatus: 'ok' });
  });

  it.each<[string, () => Response]>([
    ['works', () => page('Give us your details')],
    ['is gone', () => page('Not found', { status: 404 })],
    ['has a bot check', () => page('<div class="g-recaptcha"></div>', { status: 403 })],
    ['has an error', () => page('Oops', { status: 500 })],
  ])('warns about a redirect to an untrusted domain, even if the page there %s', async (_case, respond) => {
    const result = await check(at('https://parked.evil.example/landing', respond()));
    expect(result).toMatchObject({
      linkStatus: 'redirect',
      linkFinalUrl: 'https://parked.evil.example/landing',
      linkRedirectWarning: expect.stringMatching(/untrusted external domain \(parked\.evil\.example\)/),
    });
    expect(broker().linkRedirectWarning).toBe(result.linkRedirectWarning);
    // A later check that finds nothing wrong takes the warning away.
    await check(page('Opt out'));
    expect(broker()).toMatchObject({ linkStatus: 'ok' });
    expect(broker().linkRedirectWarning).toBeUndefined();
  });

  it('is not fooled by look-alike domains', () => {
    expect(untrustedRedirectWarning('example.com', PAGE_URL, 'https://example.com.evil.example/')).toBeDefined();
    expect(untrustedRedirectWarning('example.com', PAGE_URL, 'https://notexample.com/')).toBeDefined();
    expect(untrustedRedirectWarning('example.com', PAGE_URL, 'https://www.example.com/')).toBeUndefined();
  });

  it('checks in batches, counts what is left, and goes on with the next ones', async () => {
    sites.respond = (url) =>
      url.includes('spokeo') ? page('Gone', { status: 404 }) : at('https://evil.example/', page('Hi'));
    // Brokers without a known opt-out page are left out.
    const total = service.listBrokers().filter((b) => getKnownOptOutUrl(b)).length;
    expect(total).toBeLessThan(service.listBrokers().length);
    const first = await service.checkOptOutLinks({ limit: 10 });
    expect(first).toMatchObject({ checkedCount: 10, checkedAt: iso() });
    expect(first.remainingCount).toBe(total - 10);
    expect(sites.requests).toHaveLength(10);
    // The most important ones come first while none was ever checked.
    expect(first.results[0]!.brokerId).toBe(ID);

    clock += DAY_MS;
    const second = await service.checkOptOutLinks({ limit: 10 });
    const ids = ({ results }: typeof first) => results.map((r) => r.brokerId);
    expect(second.remainingCount).toBe(first.remainingCount);
    expect(ids(second).filter((id) => ids(first).includes(id))).toEqual([]);

    const all = await service.checkOptOutLinks({ limit: 5000 });
    expect(all).toMatchObject({ checkedCount: total, brokenCount: 1, okCount: 0, remainingCount: 0 });
    expect(all.untrustedRedirectCount).toBe(all.redirectCount);
    expect(all.checkedCount).toBe(all.brokenCount + all.redirectCount);
  });

  it('checks the brokers that are named, each once', async () => {
    sites.respond = () => page('Opt out');
    const result = await service.checkOptOutLinks({ brokerIds: [ID, 'brk_spokeo', ID, 'brk_nuwber'], limit: 2 });
    expect(result.results.map((r) => r.brokerId)).toEqual([ID, 'brk_spokeo']);
    expect(result).toMatchObject({ checkedCount: 2, okCount: 2, remainingCount: 1 });
    expect(result.summary).toMatch(/2 opt-out links: 2 working.*1 not checked this time/);
    await expect(service.checkOptOutLinks({ brokerIds: ['brk_missing'] })).rejects.toThrow(NotFoundError);
    await expect(service.checkOptOutLinks({ limit: 0 })).rejects.toThrow(ValidationError);
  });

  describe('dead domains', () => {
    const PARKED = 'https://forsale.godaddy.com/forsale/example.com';
    const failure = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) });
    const checkOne = () => service.checkOptOutLinks({ brokerIds: [ID] });
    /** Only these hosts do not resolve; every other one answers. */
    const missing = (...hosts: string[]) => (url: string) =>
      hosts.includes(new URL(url).hostname) ? Promise.reject(failure('ENOTFOUND')) : page('Hello');
    const GONE = ['example.com', 'www.example.com'];

    it.each(['unscanned', 'manual_check', 'clear'] as const)('marks a broker that is %s defunct when its domain is for sale', async (status) => {
      service.updateBroker(ID, { status });
      sites.respond = () => at(PARKED, page('Get this domain'));
      const result = await checkOne();
      const reason = 'example.com is parked or for sale (forsale.godaddy.com)';
      expect(result).toMatchObject({ autoDefunctCount: 1, brokenCount: 1, results: [{ defunctReason: reason }] });
      expect(result.summary).toContain(', 1 auto-marked defunct');
      expect(broker()).toMatchObject({
        status: 'defunct',
        lastCheckNote: reason,
        exposedFields: [],
        exposedDataPreview: {},
        linkStatus: 'broken',
        linkCheckedAt: iso(),
      });
      expect(eventsOf('status_changed')[0]).toMatchObject({ title: 'Auto-marked defunct', description: reason });
      // Marked once only.
      expect(await checkOne()).toMatchObject({ autoDefunctCount: 0 });
      expect(eventsOf('status_changed').filter((e) => e.title === 'Auto-marked defunct')).toHaveLength(1);
    });

    it('marks a broker defunct when its domain does not exist', async () => {
      sites.respond = missing(...GONE);
      const result = await checkOne();
      expect(result).toMatchObject({ autoDefunctCount: 1, unreachableCount: 1 });
      expect(broker()).toMatchObject({ status: 'defunct', linkStatus: 'unreachable', lastCheckNote: result.results[0]!.defunctReason });
      expect(broker().lastCheckNote).toContain('no longer exists');
    });

    it.each<[string, (url: string) => Response | Promise<Response>]>([
      ['the computer is offline', () => Promise.reject(failure('ENOTFOUND'))],
      ['only the bare domain is missing', missing('example.com')],
      ['a timeout', () => Promise.reject(new DOMException('Timed out', 'TimeoutError'))],
      ['an abort', () => Promise.reject(new DOMException('Aborted', 'AbortError'))],
      ['ETIMEDOUT', () => Promise.reject(failure('ETIMEDOUT'))],
      ['ECONNRESET', () => Promise.reject(failure('ECONNRESET'))],
      ['EAI_AGAIN', () => Promise.reject(failure('EAI_AGAIN'))],
      ['HTTP 403', () => page('Forbidden', { status: 403 })],
      ['HTTP 429', () => page('', { status: 429 })],
      ['HTTP 500', () => page('', { status: 500 })],
      ['HTTP 503', () => page('', { status: 503 })],
      ['a CAPTCHA', () => page('<div class="g-recaptcha"></div>')],
      ['a missing page', () => page('', { status: 404 })],
      ['a redirect to somebody else', () => at('https://evil.example/', page('Hi'))],
    ])('does not mark it because of %s', async (_case, respond) => {
      sites.respond = respond;
      const result = await checkOne();
      expect(result.autoDefunctCount).toBe(0);
      expect(result.results[0]!.defunctReason).toBeUndefined();
      expect(result.summary).not.toContain('defunct');
      expect(broker().status).toBe('unscanned');
    });

    it.each(['https://optout.vendor.example/form', 'https://privacy.example.com/form'])(
      'does not blame the broker when only the host of %s is gone',
      async (optOutUrl) => {
        await sync({ opt_out_url: optOutUrl });
        sites.respond = missing(new URL(optOutUrl).hostname);
        expect(await checkOne()).toMatchObject({ autoDefunctCount: 0, unreachableCount: 1 });
      },
    );

    it('does not blame the broker when somebody else’s site that takes its opt-outs is for sale', async () => {
      await sync({ opt_out_url: 'https://optout.vendor.example/form' });
      sites.respond = () => at(PARKED, page('Get this domain'));
      expect(await checkOne()).toMatchObject({ autoDefunctCount: 0, brokenCount: 1 });
    });

    it.each(['exposed', 'relisted', 'in_progress', 'queued', 'action_required', 'removed', 'skipped'] as const)(
      'never overwrites the status %s',
      async (status) => {
        service.updateSafetySettings({ confirmedListingsOnly: false });
        service.updateBroker(ID, { status });
        for (const respond of [() => at(PARKED, page('Get this domain')), missing(...GONE)]) {
          sites.respond = respond;
          const result = await checkOne();
          expect(result.results[0]!.defunctReason).toBeDefined();
          expect(result.autoDefunctCount).toBe(0);
          expect(broker().status).toBe(status);
        }
      },
    );
  });

  it('keeps a check of its own through a sync, until the link changes', async () => {
    await check(page('Gone', { status: 404 }));
    const checked = { linkStatus: 'broken', linkHttpStatus: 404, linkCheckedAt: iso() };
    clock += DAY_MS;
    await sync({ link_status: 'live', priority: 'standard' });
    expect(broker()).toMatchObject({ ...checked, priority: 'standard' });

    await sync({ link_status: 'live', opt_out_url: 'https://example.com/new-opt-out' });
    expect(broker()).toMatchObject({ optOutUrl: 'https://example.com/new-opt-out', linkStatus: 'ok' });
    for (const key of ['linkHttpStatus', 'linkFinalUrl', 'linkCheckedAt'] as const) expect(broker()[key]).toBeUndefined();
  });
});

// ---------------------------------------------------------------- 3. Pages

describe('page change monitor', () => {
  const FORM = '<h1>Opt out</h1><form><input name="email" type="email"><select name="state"></select></form>';
  const look = async (response: Response): Promise<PageMonitorResult> => {
    sites.respond = () => at(response.url || PAGE_URL, response);
    const { results } = await service.checkOptOutPageChanges({ brokerIds: [ID] });
    return results[0]!;
  };
  beforeEach(() => sync({}));

  it('records the first look, and finds nothing new on the same page', async () => {
    expect(await look(page(FORM))).toMatchObject({
      outcome: 'baseline',
      isBaseline: true,
      changed: false,
      snapshot: { httpStatus: 200, formFields: ['email:email', 'state:select'], hasCaptcha: false, botBlocked: false },
    });
    clock += DAY_MS;
    expect(await look(page(FORM))).toMatchObject({ outcome: 'unchanged', isBaseline: false, changed: false, changes: [] });
    expect(broker().pageChangedAt).toBeUndefined();
    expect(broker().pageChangeSummary).toBeUndefined();
    expect(eventsOf('page_changed')).toEqual([]);
  });

  it.each<[string, () => Response, string, RegExp]>([
    [
      'redirect',
      () => at('https://example.com/new-place', page(FORM)),
      'redirect_changed',
      /Now leads to https:\/\/example\.com\/new-place instead of https:\/\/example\.com\/opt-out/,
    ],
    [
      'redirect to an untrusted site',
      () => at('https://evil.example/form', page(FORM)),
      'redirect_changed',
      /https:\/\/evil\.example\/form, an untrusted external domain/,
    ],
    [
      'form',
      () => page(FORM.replace('</form>', '<input name="ssn" type="text"></form>').replace('<select name="state"></select>', '')),
      'form_fields_changed',
      /added ssn:text; removed state:select/,
    ],
    ['CAPTCHA', () => page(`${FORM}<div class="g-recaptcha" data-sitekey="k"></div>`), 'captcha_changed', /A CAPTCHA was added/],
    ['text', () => page(FORM.replace('Opt out', 'Call us to opt out')), 'page_text_changed', /text of the page changed/],
  ])('notices a changed %s', async (_case, respond, kind, summary) => {
    await look(page(FORM));
    clock += DAY_MS;
    const result = await look(respond());
    expect(result).toMatchObject({ outcome: 'changed', changed: true, isBaseline: false, changeKinds: [kind] });
    expect(broker()).toMatchObject({ pageChangedAt: iso(1), pageChangeSummary: expect.stringMatching(summary) });
    const [event, ...others] = eventsOf('page_changed');
    expect(event).toMatchObject({ createdAt: iso(1), description: expect.stringMatching(summary) });
    expect(others).toEqual([]);
    expect(service.listBrokers({ pageChangedOnly: true }).map((b) => b.id)).toEqual([ID]);

    // The page as it is now is what the next look is compared with.
    expect(await look(respond())).toMatchObject({ outcome: 'unchanged' });
    expect(broker().pageChangeSummary).toMatch(summary);
  });

  it('keeps changes that were not reviewed, and clears them when they are', async () => {
    await look(page(FORM));
    await look(page(`${FORM}<div class="h-captcha"></div>`));
    clock += DAY_MS;
    await look(page(`${FORM}<p>New rules</p><div class="h-captcha"></div>`));
    expect(broker().pageChangeSummary).toMatch(/text of the page changed.*A CAPTCHA was added/);

    const reviewed = service.acknowledgePageChange(ID);
    expect(reviewed.pageChangeSummary).toBeUndefined();
    // The date and the timeline stay as a record.
    expect(broker()).toMatchObject({ pageChangedAt: iso(1) });
    expect(broker()).toEqual(reviewed);
    expect(eventsOf('page_changed')).toHaveLength(2);
    expect(service.listBrokers({ pageChangedOnly: true })).toEqual([]);
    expect(() => service.acknowledgePageChange('brk_missing')).toThrow(NotFoundError);
  });

  it.each<[string, () => Response, PageMonitorResult['outcome']]>([
    ['a bot check', () => page('<title>Just a moment...</title>', { status: 403 }), 'bot_blocked'],
    ['a bot check that claims success', () => page('Verify you are human'), 'bot_blocked'],
    ['a server error', () => page('Oops', { status: 500 }), 'unavailable'],
    ['a missing page', () => page('Not found', { status: 404 }), 'unavailable'],
  ])('does not take %s for a change, nor for the new baseline', async (_case, respond, outcome) => {
    await look(page(FORM));
    clock += DAY_MS;
    expect(await look(respond())).toMatchObject({ outcome, changed: false, isBaseline: false });
    expect(broker().pageChangedAt).toBeUndefined();
    expect(await look(page(FORM))).toMatchObject({ outcome: 'unchanged' });
    expect(await look(page(`${FORM}<p>More</p>`))).toMatchObject({ outcome: 'changed', changeKinds: ['page_text_changed'] });
  });

  it('does not take a failed first look for a baseline', async () => {
    sites.respond = () => Promise.reject(new TypeError('fetch failed'));
    const { results, unavailableCount } = await service.checkOptOutPageChanges({ brokerIds: [ID] });
    expect(unavailableCount).toBe(1);
    expect(results[0]!.snapshot.httpStatus).toBeUndefined();
    expect(await look(page(FORM))).toMatchObject({ outcome: 'baseline', isBaseline: true });
  });

  it('starts over when a sync brings another opt-out page', async () => {
    await look(page(FORM));
    await sync({ opt_out_url: 'https://example.com/moved' });
    expect(await look(page('<p>Something else</p>'))).toMatchObject({ outcome: 'baseline', changed: false });
  });

  it('reads a batch, those not looked at for the longest time first', async () => {
    sites.respond = () => page(FORM);
    const first = await service.checkOptOutPageChanges({ limit: 5 });
    expect(first).toMatchObject({ checkedCount: 5, baselineCount: 5, changedCount: 0 });
    clock += DAY_MS;
    const second = await service.checkOptOutPageChanges({ limit: 5 });
    expect(second).toMatchObject({ baselineCount: 5, remainingCount: first.remainingCount });
  });

  it('ignores what changes on every visit', () => {
    const fields = extractFormFields(`
      <!-- <input name="old"> --><script>'<input name="scripted">'</script>
      <input type="hidden" name="csrf_token" value="1"><input type="submit" name="go"><input name="__VIEWSTATE">
      <input name="email"><textarea name='why' id=reason></textarea>`);
    expect(fields).toEqual(['email:text', 'why:textarea#reason']);

    const snapshot = (url: string) => takeSnapshot(url, 200, FORM);
    const [before, after] = [snapshot('https://example.com/o?sid=1'), snapshot('https://example.com/o/?sid=2')];
    expect(isComparable(before)).toBe(true);
    expect(compareSnapshots('example.com', before, after)).toEqual({ changeKinds: [], changes: [] });
  });
});

// ---------------------------------------------------------------- 4. Editorial details

describe('priority, automation tier, CA DROP and readd_days', () => {
  it('takes them from the registry, and fills gaps with defaults', () => {
    expect(mapRegistryBroker(RAW)).toMatchObject({
      priority: 'crucial',
      automationTier: 'assisted',
      readdDays: 45,
      caDropEligible: true,
      linkStatus: 'ok',
    });
    const bare = { ...RAW, priority: 'urgent', tier: null, readd_days: null, link_status: 'odd' };
    expect(mapRegistryBroker(bare)).toMatchObject({ priority: 'standard', automationTier: 'assisted', readdDays: 90, linkStatus: 'unknown' });
    expect(mapRegistryBroker({ ...bare, id_required: true })).toMatchObject({ priority: 'high', automationTier: 'guided' });
    expect(mapRegistryBroker({ ...RAW, link_status: 'bot-blocked' })).toMatchObject({ linkStatus: 'bot_blocked' });
  });

  it('knows which brokers California’s Delete Act is about', () => {
    expect(isCaDropEligible('people_search')).toBe(true);
    expect(isCaDropEligible('financial_credit')).toBe(false);
    expect(isCaDropEligible('financial_credit', ['gdpr'])).toBe(false);
    expect(isCaDropEligible('financial_credit', ['CCPA'])).toBe(true);
  });

  it('filters by all of them', async () => {
    sites.respond = refuse;
    await sync(
      {},
      { id: 'b', domain: 'b.example', name: 'B', priority: 'high', link_status: 'broken', opt_out_url: 'https://b.example/o' },
      { id: 'c', domain: 'c.example', name: 'C', priority: 'standard', category: 'credit_bureaus', legal_basis: ['fcra'], opt_out_url: null },
    );
    const ids = (filter: Parameters<CloakedService['listBrokers']>[0]) => service.listBrokers(filter).map((b) => b.id);
    expect(ids({ priority: 'crucial' })).toEqual([ID]);
    expect(ids({ priority: 'high' })).toContain('brk_b.example');
    expect(ids({ linkStatus: 'broken' })).toEqual(['brk_b.example']);
    expect(ids({ caDropEligible: true })).toEqual(expect.arrayContaining([ID, 'brk_b.example']));
    expect(ids({ caDropEligible: false })).toContain('brk_c.example');
    expect(ids({ caDropEligible: true }).length + ids({ caDropEligible: false }).length).toBe(service.listBrokers().length);
    expect(ids({ pageChangedOnly: true })).toEqual([]);
    expect(ids({ priority: 'crucial', linkStatus: 'broken' })).toEqual([]);
    expect(() => service.listBrokers({ priority: 'urgent' as 'high' })).toThrow(ValidationError);
  });

  it('gives every starter broker sensible values', () => {
    for (const b of service.listBrokers()) {
      expect(b, b.name).toMatchObject({ ...editorialDefaults(b), linkStatus: 'unknown' });
    }
  });

  it('puts removed brokers in the re-check schedule by their own cycle', async () => {
    const cycle = (name: string, readd_days: number) => ({ id: name, name, domain: `${name}.example`, readd_days, opt_out_url: null });
    await sync(cycle('month', 30), cycle('today', 40), cycle('fortnight', 54), cycle('later', 55), cycle('year', 365), cycle('kept', 30));
    const idOf = (name: string) => `brk_${name}.example`;
    expect(service.getRecheckSchedule()).toEqual({ generatedAt: iso(), overdue: [], dueSoon: [], upcoming: [] });
    for (const name of ['year', 'later', 'fortnight', 'today', 'month']) service.updateBroker(idOf(name), { status: 'removed' });
    expect(broker(idOf('month'))).toMatchObject({ readdDays: 30, removedAt: iso(), nextRecheckDueAt: iso(30) });

    clock += 40 * DAY_MS;
    const schedule = service.getRecheckSchedule();
    const names = (list: DataBroker[]) => list.map((b) => b.name);
    expect(schedule.generatedAt).toBe(iso(40));
    // The most urgent first. The day itself counts as due, and so does the 14th day as soon.
    expect(names(schedule.overdue)).toEqual(['month', 'today']);
    expect(names(schedule.dueSoon)).toEqual(['fortnight']);
    expect(names(schedule.upcoming)).toEqual(['later', 'year']);

    // Only removed listings have a date.
    service.updateBroker(idOf('month'), { status: 'exposed' });
    expect(broker(idOf('month')).nextRecheckDueAt).toBeUndefined();
    expect(names(service.getRecheckSchedule().overdue)).toEqual(['today']);
  });
});

// ---------------------------------------------------------------- 5. Migration

describe('upgrading version 5', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cloaked-tools-test-'));
  });
  // The outer afterEach has not run yet, and Windows cannot delete an open file.
  afterEach(() => {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps every row, fills in the new columns, and can use all of the new tools', async () => {
    const dbPath = join(dir, 'cloaked.db');
    service.close();
    service = create({ dbPath, seedMode: 'demo' });
    await sync({}, { id: 'spokeo', domain: 'spokeo.com', opt_out_url: 'https://www.spokeo.com/optout' });
    service.updateBroker('brk_spokeo', { notes: 'Took two tries' });
    service.updateBroker(ID, { status: 'removed' });
    sites.respond = () => page('Gone', { status: 404 });
    await service.checkOptOutLinks({ brokerIds: [ID] });
    const state = () => [
      service.getProfile(),
      service.listAliases(),
      service.listBreaches(),
      service.getMonitoringSettings(),
      service.getSafetySettings(),
      statusWithoutV6(service.getRegistrySyncStatus()),
      service.getBrokerDetail('brk_spokeo').events,
    ];
    /** Without what the link check above found, which version 5 could not save. */
    const brokers = () =>
      service
        .listBrokers()
        .map(({ linkHttpStatus: _1, linkFinalUrl: _2, linkCheckedAt: _3, ...b }) => withoutV6(b as DataBroker))
        .sort((a, b) => a.id.localeCompare(b.id));
    const before = [state(), brokers()];
    service.close();

    const old = new DatabaseSync(dbPath);
    removeV6(old);
    old.close();

    service = create({ dbPath });
    expect([state(), brokers()]).toEqual(before);
    for (const b of service.listBrokers()) {
      expect(b, b.name).toMatchObject({ ...editorialDefaults(b), linkStatus: 'unknown' });
      for (const key of ['linkCheckedAt', 'linkRedirectWarning', 'pageChangedAt', 'pageChangeSummary'] as const) {
        expect(b[key], b.name).toBeUndefined();
      }
    }
    expect(service.getRegistrySyncStatus()).toMatchObject({
      datasetVersion: null, contentHash: null, hashVerified: false, authoredCount: 0, backlogCount: 0, unverifiedCount: 0,
    });
    const check = new DatabaseSync(dbPath, { readOnly: true });
    expect(check.prepare('PRAGMA user_version').get()).toEqual({ user_version: 8 });
    expect(check.prepare('SELECT COUNT(*) AS n FROM opt_out_snapshots').get()).toEqual({ n: 0 });
    check.close();

    expect(service.getRecheckSchedule().upcoming.map((b) => b.id)).toContain(ID);
    sites.respond = () => page('Opt out');
    expect(await service.checkOptOutPageChanges({ brokerIds: [ID] })).toMatchObject({ baselineCount: 1 });
    expect(await service.checkOptOutLinks({ brokerIds: [ID] })).toMatchObject({ okCount: 1 });
    await sync({});
    expect(broker()).toMatchObject({ status: 'removed', priority: 'crucial', readdDays: 45, linkStatus: 'ok' });
    expect(service.getRegistrySyncStatus()).toMatchObject({ datasetVersion: '9.9.9', hashVerified: true });
  });
});
