import { describe, expect, it } from 'vitest';
import { BROKER_CATALOG } from '../core/catalog';
import { editorialDefaults } from '../core/editorial';
import {
  checkBrokerLive,
  detectBotChallenge,
  isDnsNotFound,
  matchProfileInHtml,
  runLiveScanBatch,
  visibleText,
} from '../core/live-scanner';
import { CloakedService } from '../core/service';
import type { DataBroker, ProtectedProfile, ScanProgressEvent } from '../shared/types';
import { fakeSites, page } from './fixtures/fake-sites';

const EMPTY: ProtectedProfile = {
  id: 'primary',
  isConfigured: true,
  isDemo: false,
  fullName: '',
  formerNames: [],
  dob: '',
  addresses: [],
  phones: [],
  emails: [],
  relatives: [],
  employers: [],
  updatedAt: '2026-03-10T12:00:00.000Z',
};
const SAM: ProtectedProfile = {
  ...EMPTY,
  fullName: 'Sam Rivera',
  formerNames: ['Samuel Ortiz'],
  phones: ['+1 (415) 555-0137'],
  emails: ['sam@example.com'],
  addresses: ['9 N Elm Street, Austin, TX 78701', '305 Birchwood Lane Apt 4B, Portland, OR 97209'],
  employers: ['Example Co'],
};

const broker = (domain: string): DataBroker => ({
  ...BROKER_CATALOG.find((b) => b.domain === domain)!,
  status: 'unscanned',
  asksMoreThanExposed: false,
  exposedFields: [],
  exposedDataPreview: {},
  lastScannedAt: '',
  reappearanceCount: 0,
  isCustom: false,
  ...editorialDefaults({ category: 'people_search', riskLevel: 'high', optOutMethod: 'automated_form' }),
  linkStatus: 'unknown',
  submittedEmails: [],
});
const SPOKEO = broker('spokeo.com');
const fieldsIn = (html: string, profile = SAM) => matchProfileInHtml(html, profile, SPOKEO).matchedFields;

describe('detectBotChallenge', () => {
  it.each([
    [403, 'Forbidden', /HTTP 403/],
    [429, '', /limiting automated requests/],
    [503, '', /HTTP 503/],
    [200, '<title>Just a moment...</title>', /Cloudflare/],
    [200, '<div class="cf-turnstile">', /Cloudflare/],
    [200, '<div class="g-recaptcha">', /reCAPTCHA/],
    [200, '<script src="https://hcaptcha.com/1/api.js">', /hCaptcha/],
    [200, '<div id="_pxCaptcha">', /PerimeterX/],
    [200, 'geo.captcha-delivery.com DataDome', /DataDome/],
    [200, 'Verify you are human', /human-verification/],
    [200, 'Access Denied', /access block/],
  ])('explains HTTP %i with "%s"', (status, body, reason) => {
    expect(detectBotChallenge(status, body)).toMatch(reason);
  });

  it('reads the Cloudflare header, and lets ordinary pages through', () => {
    expect(detectBotChallenge(200, '', new Headers({ 'cf-mitigated': 'challenge' }))).toMatch(/Cloudflare/);
    expect(detectBotChallenge(200, '<h1>Sam Rivera</h1>')).toBeNull();
    expect(detectBotChallenge(404, 'Not found')).toBeNull();
  });
});

describe('matchProfileInHtml', () => {
  it.each([
    ['SAM  RIVERA', ['Full Name']],
    ['<b>Sam</b>&nbsp;<i>Rivera</i>', ['Full Name']],
    ['Sam J. Rivera', ['Full Name']],
    ['Rivera, Sam', ['Full Name']],
    ['Formerly Samuel Ortiz', ['Full Name']],
    ['(415) 555-0137', ['Phone Number']],
    ['4155550137', ['Phone Number']],
    ['+1 415.555.0137', ['Phone Number']],
    ['mail SAM@example.com.', ['Email Address']],
    ['9 Elm St', ['Current Address']],
    ['305 birchwood ln', ['Past Addresses']],
    ['Sam Rivera, 555-0137, Austin, TX, works at Example Co', ['Full Name', 'Phone Number', 'City & State', 'Employer']],
  ])('finds %s', (html, fields) => {
    expect(fieldsIn(html)).toEqual(fields);
  });

  it.each([
    'Sam Riveras',
    'Samantha Rivera-Lopez and Joan Rivera',
    '14155550137999',
    'notsam@example.com',
    'sam@example.com.au',
    '19 Elm Street',
    // Shared by many people, so not enough alone.
    'Austin, TX',
    'Call 555-0137',
    'Example Co',
    '<script>var name = "Sam Rivera"</script><style>/* Sam Rivera */</style><title>Sam Rivera</title><!-- Sam Rivera -->',
    '<input value="Sam Rivera">',
  ])('does not take %s for the user', (html) => {
    expect(fieldsIn(html)).toEqual([]);
  });

  it('finds nothing for an empty profile, or one with only a first name', () => {
    const html = 'undefined null Sam Rivera (415) 555-0137 sam@example.com 9 Elm Street';
    expect(fieldsIn(html, EMPTY)).toEqual([]);
    expect(fieldsIn(html, { ...EMPTY, fullName: 'Sam' })).toEqual([]);
  });

  it('masks what it found and quotes the page', () => {
    expect(matchProfileInHtml('<p>Results</p> Sam Rivera (415) 555-0137', SAM, SPOKEO)).toEqual({
      matchedFields: ['Full Name', 'Phone Number'],
      matchedPreview: { 'Full Name': 'Sam Rivera', 'Phone Number': '+1 (415) 555-••37' },
      snippet: 'Results Sam Rivera (415) 555-0137',
    });
  });

  it('stays fast on hostile pages', () => {
    for (const piece of ['<script', '<!--', '<a', '&#', ' ', '4', 'Sam ']) {
      const startedAt = performance.now();
      fieldsIn(piece.repeat(Math.ceil((512 * 1024) / piece.length)));
      expect(performance.now() - startedAt, piece).toBeLessThan(2000);
    }
  });

  it('decodes entities without failing on invalid ones', () => {
    expect(visibleText('a &amp; b &#39;c&#x27; &#9999999; &bogus;')).toBe("a & b 'c' &bogus;");
  });
});

describe('checkBrokerLive', () => {
  const check = (respond: () => Response | Promise<Response>, profile = SAM, target = SPOKEO) => {
    const sites = fakeSites();
    sites.respond = respond;
    return checkBrokerLive(target, profile, { fetchImpl: sites.fetchImpl }).then((result) => ({ result, sites }));
  };

  it('reports a match with where and what it found', async () => {
    const { result } = await check(() => page('Sam Rivera lives in Austin, TX'));
    expect(result).toMatchObject({
      outcome: 'exposed',
      httpStatus: 200,
      checkedUrl: 'https://www.spokeo.com/Sam-Rivera',
      matchedFields: ['Full Name', 'City & State'],
    });
    expect(result.note).not.toContain('confirm that it is you');
  });

  it('warns when only the name that was searched for matched', async () => {
    expect((await check(() => page('Sam Rivera, age 71'))).result.note).toContain('confirm that it is you');
  });

  it.each(['No results for Sam Rivera', 'We couldn’t find Sam Rivera', '0 records found for Sam Rivera'])(
    'does not take the echoed search in "%s" for a listing',
    async (text) => {
      expect((await check(() => page(text))).result).toMatchObject({ outcome: 'clear', httpStatus: 200 });
    },
  );

  it('does not contact a site that has no search for the profile, and never calls it clear', async () => {
    for (const [domain, profile] of [
      ['acxiom.com', SAM],
      ['radaris.com', SAM],
      ['411.com', { ...EMPTY, fullName: 'Sam Rivera' }],
      ['spokeo.com', { ...EMPTY, fullName: 'Sam' }],
    ] as const) {
      const { result, sites } = await check(() => page(''), profile, broker(domain));
      expect(result.outcome, domain).toBe('no_public_search');
      expect(sites.requests, domain).toEqual([]);
    }
  });

  it('stops at a bot check, even on a page that names the user', async () => {
    const { result, sites } = await check(() => page('Sam Rivera <div class="g-recaptcha">'));
    expect(result.outcome).toBe('blocked_bot_check');
    expect(result.matchedFields).toBeUndefined();
    expect(sites.requests).toHaveLength(1);
  });

  it.each<[string, () => Response | Promise<Response>]>([
    ['a missing page', () => page('Not found', { status: 404 })],
    ['a server error', () => page('', { status: 500 })],
    ['a network error', () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }))],
    ['a page without content', () => page('<div id="root"></div>')],
    ['a page that needs scripts', () => page('Loading <noscript>Please enable JavaScript</noscript>')],
    [
      'a search sent to the home page',
      () => Object.defineProperties(page('Welcome'), { redirected: { value: true }, url: { value: 'https://www.spokeo.com/' } }),
    ],
  ])('reports %s as unreachable, never as clear', async (_name, respond) => {
    expect((await check(respond)).result.outcome).toBe('unreachable');
  });

  it('gives up on a site that does not answer', async () => {
    const fetchImpl: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason));
      });
    // The timeout of AbortSignal does not keep the process alive by itself.
    const keepAlive = setInterval(() => {}, 5);
    const result = await checkBrokerLive(SPOKEO, SAM, { fetchImpl, timeoutMs: 20 });
    clearInterval(keepAlive);
    expect(result).toMatchObject({ outcome: 'unreachable', note: expect.stringContaining('did not answer') });
  });

  it('reads only the start of an endless page', async () => {
    let chunks = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        chunks++;
        controller.enqueue(new Uint8Array(64 * 1024).fill(97));
      },
    });
    expect((await check(() => new Response(endless))).result.outcome).toBe('clear');
    expect(chunks).toBeLessThan(12);
  });
});

describe('isDnsNotFound', () => {
  it.each<[string, unknown]>([
    ['the cause of a failed fetch', Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } })],
    ['its own code', { code: 'EAI_NONAME' }],
    ['the message', new Error('getaddrinfo ENOTFOUND dead.example')],
    ['the message of the cause', new TypeError('fetch failed', { cause: new Error('getaddrinfo EAI_NONAME dead.example') })],
    ['a cause that is text', new TypeError('fetch failed', { cause: 'ENOTFOUND' })],
  ])('reads %s', (_case, error) => {
    expect(isDnsNotFound(error)).toBe(true);
  });

  it.each<[string, unknown]>([
    ['a timeout', new DOMException('ENOTFOUND', 'TimeoutError')],
    ['an abort', new DOMException('ENOTFOUND', 'AbortError')],
    ['another code, whatever the message', { message: 'ENOTFOUND', cause: { code: 'ETIMEDOUT' } }],
    ['a dropped connection', { cause: { code: 'ECONNRESET' } }],
    ['a DNS server that does not answer', { cause: { code: 'EAI_AGAIN' } }],
    ['a plain failure', new TypeError('fetch failed')],
    ['nothing', undefined],
    ['text', 'ENOTFOUND'],
  ])('leaves out %s', (_case, error) => {
    expect(isDnsNotFound(error)).toBe(false);
  });
});

describe('an exposure scan of dead domains', () => {
  const failure = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: { code } });
  const notFound = (url: string) => (/spokeo\.com/.test(url) ? Promise.reject(failure('ENOTFOUND')) : page('Nobody'));
  const parked = (url: string) =>
    /spokeo\.com/.test(url)
      ? Object.defineProperty(page('Offers'), 'url', { value: 'https://dan.com/buy-domain/spokeo.com' })
      : page('Nobody');

  const withService = async (run: (service: CloakedService, sites: ReturnType<typeof fakeSites>) => Promise<void>) => {
    const sites = fakeSites();
    const service = new CloakedService({ dbPath: ':memory:', fetchImpl: sites.fetchImpl });
    try {
      service.updateProfile({ fullName: 'Sam Rivera', phones: SAM.phones, emails: SAM.emails });
      await run(service, sites);
    } finally {
      service.close();
    }
  };
  const spokeo = (service: CloakedService) => service.getBrokerDetail('brk_spokeo');

  it.each([
    ['does not exist', notFound, /no longer exists/],
    ['is for sale', parked, /parked or for sale \(dan\.com\)/],
  ])('marks the broker defunct when its domain %s', (_case, respond, reason) =>
    withService(async (service, sites) => {
      sites.respond = respond;
      const result = await service.runExposureScan();
      expect(result).toMatchObject({ autoDefunctCount: 1, unreachableCount: 1 });
      expect(result.summary).toContain(', 1 auto-marked defunct');
      const { broker, events } = spokeo(service);
      expect(broker).toMatchObject({ status: 'defunct', lastCheckNote: expect.stringMatching(reason), exposedFields: [] });
      expect(broker.lastScannedAt).not.toBe('');
      expect(events[0]).toMatchObject({ eventType: 'status_changed', title: 'Auto-marked defunct', description: broker.lastCheckNote });
    }),
  );

  it.each<[string, () => Response | Promise<Response>]>([
    ['being offline', () => Promise.reject(failure('ENOTFOUND'))],
    ['a timeout', () => Promise.reject(new DOMException('Aborted', 'AbortError'))],
    ['ETIMEDOUT', () => Promise.reject(failure('ETIMEDOUT'))],
    ['a bot block', () => page('Forbidden', { status: 403 })],
  ])('marks nothing because of %s', (_case, respond) =>
    withService(async (service, sites) => {
      sites.respond = respond;
      const result = await service.runExposureScan();
      expect(result.autoDefunctCount).toBe(0);
      expect(result.summary).not.toContain('defunct');
      expect(service.getOverview().brokersByStatus.defunct).toBe(0);
      expect(spokeo(service).broker.status).toBe('manual_check');
    }),
  );

  it.each(['exposed', 'in_progress', 'removed'] as const)('never overwrites the status %s', (status) =>
    withService(async (service, sites) => {
      service.updateBroker('brk_spokeo', { status });
      sites.respond = notFound;
      expect((await service.runExposureScan()).autoDefunctCount).toBe(0);
      expect(spokeo(service).broker.status).toBe(status);
    }),
  );
});

describe('runLiveScanBatch', () => {
  it('keeps the order, limits concurrency and reports progress', async () => {
    const brokers = BROKER_CATALOG.map(({ domain }) => broker(domain));
    const events: ScanProgressEvent[] = [];
    let active = 0;
    let peak = 0;
    const fetchImpl: typeof fetch = async () => {
      peak = Math.max(peak, ++active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active--;
      return page('Nobody');
    };
    const results = await runLiveScanBatch(brokers, SAM, { concurrency: 3, fetchImpl, onProgress: (e) => events.push(e) });
    expect(results.map((r) => r.brokerId)).toEqual(brokers.map((b) => b.id));
    expect(peak).toBe(3);
    expect(events.map((e) => e.completed)).toEqual(brokers.map((_, i) => i + 1));
    expect(await runLiveScanBatch([], SAM, { fetchImpl })).toEqual([]);
  });
});
