import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getBrokerLinks } from '../core/catalog';
import {
  REGISTRY_LICENSE,
  REGISTRY_MANIFEST_URL,
  REGISTRY_RAW_URL,
  REGISTRY_REPO,
  type RegistryBroker,
  fetchGitHubRegistry,
  loadBundledRegistry,
  mapRegistryBroker,
  parseRegistry,
} from '../core/registry-sync';
import { ValidationError } from '../core/schemas';
import { CloakedService } from '../core/service';
import { REGISTRY_SNAPSHOT_COUNT } from '../shared/registry';
import { BROKER_CATEGORIES, type DataBroker, type PrivacyReport } from '../shared/types';
import { removeV6 } from './fixtures/downgrade';
import { serveRegistry } from './fixtures/fake-registry';
import { type FakeSites, fakeSites } from './fixtures/fake-sites';

const START = Date.parse('2026-03-10T12:00:00.000Z');
const RAW = {
  id: 'example-com',
  name: 'Example People',
  domain: 'example.com',
  category: 'people_search',
  people_search: true,
  priority: 'standard',
  method: 'form',
  opt_out_url: 'https://example.com/opt-out',
  opt_out_email: 'privacy@example.com',
  captcha: false,
  id_required: false,
  phone_required: false,
  charges_fee: false,
  required_fields: ['full_name', 'email'],
  legal_basis: ['ccpa'],
  last_verified: '2026-07-03',
  notes: 'A short note.',
  instructions_md: '1. Open the form.\n2. Submit it.',
};
const map = (overrides: Record<string, unknown> = {}): RegistryBroker => {
  const broker = mapRegistryBroker({ ...RAW, ...overrides });
  if (!broker) throw new Error('Expected the entry to be usable');
  return broker;
};

let sites: FakeSites;
let service: CloakedService;

const create = (options: ConstructorParameters<typeof CloakedService>[0] = {}) =>
  new CloakedService({ dbPath: ':memory:', now: () => new Date(START), fetchImpl: sites.fetchImpl, ...options });
const byDomain = (domain: string): DataBroker => service.listBrokers().find((b) => b.domain === domain)!;

beforeEach(() => {
  sites = fakeSites();
  sites.respond = (url) => {
    throw new Error(`Unexpected request to ${url}`);
  };
  service = create();
});
afterEach(() => service.close());

describe('mapRegistryBroker', () => {
  it('maps an ordinary entry', () => {
    expect(map()).toMatchObject({
      name: 'Example People',
      domain: 'example.com',
      category: 'people_search',
      riskLevel: 'medium',
      optOutMethod: 'automated_form',
      removalTier: 'basic',
      requiredInfoToRemove: ['Full Name', 'Email Address (alias recommended)'],
      privacyEmail: 'privacy@example.com',
      optOutUrl: 'https://example.com/opt-out',
      instructionsMd: '1. Open the form.\n2. Submit it.',
      hasPublicSearch: true,
      requiresCaptcha: false,
      requiresId: false,
      requiresPhone: false,
      chargesFee: false,
      lastVerifiedAt: '2026-07-03',
    });
    expect(map().sharingRiskNote).toMatch(/CCPA.*last verified on 2026-07-03.*A short note\./);
  });

  it('normalizes the domain', () => {
    expect(map({ domain: 'WWW.Example.COM' }).domain).toBe('example.com');
  });

  it.each([
    [{ id_required: true }, 'Government ID', /government ID/],
    [{ phone_required: true }, 'Phone Verification', /phone verification/],
    [{ required_fields: ['dob'] }, 'Date of Birth', /date of birth/],
    [{ required_fields: ['ssn'] }, 'SSN', /Social Security/],
    [{ required_fields: ['gov_id'] }, 'Government ID', /government ID/],
    [{ required_fields: ["Driver's license"] }, "Driver's License", /government ID/],
  ])('takes %j for sensitive', (overrides, label, note) => {
    const broker = map(overrides);
    expect(broker.removalTier).toBe('sensitive');
    expect(broker.requiredInfoToRemove).toContain(label);
    expect(broker.sharingRiskNote).toMatch(note);
  });

  it('takes a broker that charges a fee for sensitive', () => {
    expect(map({ charges_fee: true })).toMatchObject({
      removalTier: 'sensitive',
      chargesFee: true,
      sharingRiskNote: expect.stringContaining('Charges a fee'),
    });
  });

  it('lists a CAPTCHA without making the broker sensitive, and nothing twice', () => {
    expect(map({ captcha: true })).toMatchObject({ removalTier: 'basic', requiresCaptcha: true });
    expect(map({ captcha: true }).requiredInfoToRemove).toContain('CAPTCHA');
    expect(map({ required_fields: ['gov_id'], id_required: true }).requiredInfoToRemove).toEqual(['Government ID']);
  });

  it.each([
    ['people_search', 'people_search'],
    ['background_checks', 'background_check'],
    ['tenant_screening', 'background_check'],
    ['marketing_data_broker', 'marketing_adtech'],
    ['adtech_identity_resolution', 'marketing_adtech'],
    ['identity_verification', 'background_check'],
    ['credit_bureaus', 'financial_credit'],
    ['wealth_screening', 'financial_credit'],
    ['property_records', 'public_records'],
    ['political_voter_data', 'public_records'],
    ['b2b_contact_data', 'b2b_leadgen'],
    ['lead_generation', 'b2b_leadgen'],
  ])('puts %s under %s', (category, expected) => {
    expect(map({ category, people_search: false }).category).toBe(expected);
  });

  it('files an unknown category by whether people can be looked up', () => {
    expect(map({ category: 'something_new', people_search: true }).category).toBe('people_search');
    expect(map({ category: 'something_new', people_search: false }).category).toBe('marketing_adtech');
  });

  it('works out the opt-out method', () => {
    expect(map({ id_required: true, method: 'email' }).optOutMethod).toBe('manual_verification');
    expect(map({ phone_required: true }).optOutMethod).toBe('manual_verification');
    expect(map({ method: 'email' }).optOutMethod).toBe('ccpa_email');
    expect(map({ method: 'portal', opt_out_url: null }).optOutMethod).toBe('ccpa_email');
    expect(map({ method: 'portal' }).optOutMethod).toBe('automated_form');
  });

  it('works out the risk level', () => {
    expect(map({ priority: 'crucial' }).riskLevel).toBe('high');
    expect(map({ priority: 'high' }).riskLevel).toBe('high');
    expect(map({ priority: 'standard', id_required: true }).riskLevel).toBe('high');
    expect(map({ priority: 'medium', people_search: false }).riskLevel).toBe('medium');
    expect(map({ priority: 'standard', people_search: false }).riskLevel).toBe('low');
  });

  it.each([
    'http://example.com/opt-out',
    'javascript:alert(1)',
    'https://user:secret@example.com/',
    '<verify: exact opt-out page>',
    '<verify:https://example.com/>',
    'not a link',
    '',
    null,
    42,
  ])('drops the opt-out address %j', (opt_out_url) => {
    expect(map({ opt_out_url }).optOutUrl).toBeUndefined();
  });

  it.each(['<verify: address>', 'privacy@', 'a@b.com, c@d.com', '', null, 7])('drops the email address %j', (opt_out_email) => {
    expect(map({ opt_out_email }).privacyEmail).toBeUndefined();
  });

  it('says when the registry has not verified an entry', () => {
    const broker = map({ last_verified: null });
    expect(broker.lastVerifiedAt).toBeUndefined();
    expect(broker.sharingRiskNote).toContain('has not verified this entry');
  });

  it('shortens long notes and leaves out comments for the editors of the registry', () => {
    expect(map({ notes: 'word '.repeat(600) }).sharingRiskNote.length).toBeLessThan(800);
    expect(map({ instructions_md: '<!-- internal -->\n1. Go.' }).instructionsMd).toBe('1. Go.');
    expect(map({ instructions_md: '<!-- only this -->' }).instructionsMd).toBeUndefined();
  });

  it('needs only a name and a domain, and ignores what it does not know', () => {
    expect(mapRegistryBroker({ name: 'Bare', domain: 'bare.example', extra: { a: 1 }, required_fields: 'none', captcha: 'yes' })).toMatchObject({
      domain: 'bare.example',
      requiredInfoToRemove: [],
      requiresCaptcha: false,
      removalTier: 'basic',
    });
  });

  it.each([null, 'text', {}, { name: 'No domain' }, { domain: 'no-name.com' }, { name: 'Bad', domain: 'not a domain' }])(
    'returns nothing for %j',
    (raw) => {
      expect(mapRegistryBroker(raw)).toBeUndefined();
    },
  );
});

describe('reading a registry', () => {
  it('skips malformed and repeated entries', () => {
    const { brokers, skippedCount } = parseRegistry({ brokers: [RAW, null, { name: 'x' }, { ...RAW, domain: 'www.example.com' }] });
    expect(brokers.map((b) => b.domain)).toEqual(['example.com']);
    expect(skippedCount).toBe(3);
  });

  it.each([null, [], {}, { brokers: 'many' }, { brokers: [] }, { brokers: [{}] }])('refuses %j', (json) => {
    expect(() => parseRegistry(json)).toThrow(/registry/);
  });

  it('can use every entry of the bundled copy', async () => {
    const { brokers, skippedCount } = await loadBundledRegistry();
    expect(brokers).toHaveLength(REGISTRY_SNAPSHOT_COUNT);
    expect(skippedCount).toBe(0);
    for (const broker of brokers) {
      expect(BROKER_CATEGORIES).toContain(broker.category);
      expect(broker.optOutUrl ?? 'https://').toMatch(/^https:\/\//);
      if (broker.requiresId || broker.requiresPhone || broker.chargesFee) expect(broker.removalTier).toBe('sensitive');
    }
    expect(new Set(brokers.map((b) => b.category)).size).toBe(BROKER_CATEGORIES.length);
  });

  it('downloads from GitHub with a time limit', async () => {
    const requests: string[] = [];
    const { brokers, dataset } = await fetchGitHubRegistry(async (input, init) => {
      requests.push(String(input));
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      return serveRegistry(RAW)(String(input));
    });
    expect(requests).toEqual([REGISTRY_RAW_URL, REGISTRY_MANIFEST_URL]);
    expect(brokers).toHaveLength(1);
    expect(dataset).toMatchObject({ datasetVersion: '9.9.9', hashVerified: true });
  });
});

describe('syncBrokerRegistry', () => {
  it('starts out not synced', () => {
    expect(service.getRegistrySyncStatus()).toEqual({
      sourceRepo: REGISTRY_REPO,
      sourceUrl: REGISTRY_RAW_URL,
      license: REGISTRY_LICENSE,
      lastSyncedAt: null,
      source: null,
      totalBrokers: 65,
      registryBrokers: 0,
      lastAdded: 0,
      lastUpdated: 0,
      usedFallback: false,
      datasetVersion: null,
      contentHash: null,
      hashVerified: false,
      authoredCount: 0,
      backlogCount: 0,
      unverifiedCount: 0,
    });
  });

  it('imports the whole bundled copy without a request', async () => {
    const result = await service.syncBrokerRegistry({ source: 'bundled' });
    expect(sites.requests).toEqual([]);
    expect(result).toMatchObject({
      source: 'bundled',
      usedFallback: false,
      skippedCount: 0,
      sourceRepo: REGISTRY_REPO,
      syncedAt: new Date(START).toISOString(),
    });
    expect(result.addedCount).toBeGreaterThan(500);
    expect(result.updatedCount).toBeGreaterThan(40);
    expect(result.addedCount + result.updatedCount).toBe(REGISTRY_SNAPSHOT_COUNT);
    expect(result.totalBrokers).toBe(65 + result.addedCount);
    expect(service.listBrokers()).toHaveLength(result.totalBrokers);

    const added = service.listBrokers().filter((b) => b.registrySource && b.id === `brk_${b.domain}`);
    expect(added).toHaveLength(result.addedCount);
    for (const b of added) expect(b).toMatchObject({ status: 'unscanned', isCustom: false, lastScannedAt: '', exposedFields: [] });
    // Ids work wherever a broker is looked up.
    expect(service.getBrokerDetail(added[0]!.id).broker).toEqual(added[0]);
    expect(service.getRegistrySyncStatus()).toMatchObject({
      lastSyncedAt: result.syncedAt,
      source: 'bundled',
      totalBrokers: result.totalBrokers,
      registryBrokers: REGISTRY_SNAPSHOT_COUNT,
      lastAdded: result.addedCount,
      lastUpdated: result.updatedCount,
    });
  });

  it('adds nothing the second time', async () => {
    const first = await service.syncBrokerRegistry({ source: 'bundled' });
    const before = service.listBrokers();
    const second = await service.syncBrokerRegistry({ source: 'bundled' });
    expect(second).toMatchObject({ addedCount: 0, updatedCount: REGISTRY_SNAPSHOT_COUNT, totalBrokers: first.totalBrokers });
    expect(service.listBrokers()).toEqual(before);
  });

  it('never changes what belongs to the user', async () => {
    service.close();
    service = create({ seedMode: 'demo' });
    service.updateBroker('brk_spokeo', { notes: 'Ticket 4711' });
    service.updateBroker('brk_truepeoplesearch', { status: 'removed' });
    service.updateBroker('brk_nuwber', { status: 'skipped', notes: 'Not worth it' });
    service.markEmailOptOutSent('brk_rocketreach', 'privacy@rocketreach.co', 'mailto');
    service.addCustomBroker({
      name: 'My Find',
      domain: 'hireright.com',
      category: 'people_search',
      riskLevel: 'low',
      exposedFields: ['Full Name'],
      notes: 'Found by me',
    });
    const before = service.listBrokers();
    expect(new Set(before.map((b) => b.status))).toEqual(
      new Set(['removed', 'in_progress', 'skipped', 'exposed', 'relisted', 'action_required', 'clear']),
    );
    const timeline = service.getBrokerDetail('brk_spokeo').events;

    await service.syncBrokerRegistry({ source: 'bundled' });

    // Everything that a sync may touch. All other fields have to be exactly as they were.
    const withoutRegistryDetails = ({
      optOutUrl: _1, privacyEmail: _2, removalTier: _3, requiredInfoToRemove: _4, sharingRiskNote: _5, instructionsMd: _6,
      requiresCaptcha: _7, requiresId: _8, requiresPhone: _9, chargesFee: _10, lastVerifiedAt: _11, registrySource: _12,
      hasPublicSearch: _13, asksMoreThanExposed: _14, priority: _15, automationTier: _16, readdDays: _17,
      nextRecheckDueAt: _18, caDropEligible: _19, linkStatus: _20, ...rest
    }: DataBroker) => rest;
    const after = new Map(service.listBrokers().map((b) => [b.id, b]));
    for (const b of before) expect(withoutRegistryDetails(after.get(b.id)!), b.id).toEqual(withoutRegistryDetails(b));
    expect(service.getBrokerDetail('brk_spokeo').events).toEqual(timeline);

    const spokeo = after.get('brk_spokeo')!;
    expect(spokeo).toMatchObject({ status: 'removed', notes: 'Ticket 4711', removedAt: expect.any(String) });
    expect(spokeo).toMatchObject({
      optOutUrl: 'https://www.spokeo.com/optout',
      instructionsMd: expect.stringContaining('1. '),
      registrySource: REGISTRY_REPO,
    });
    expect(after.get('brk_truepeoplesearch')).toMatchObject({
      status: 'removed',
      removedAt: new Date(START).toISOString(),
      privacyEmail: 'support@truepeoplesearch.com',
    });
    expect(after.get('brk_nuwber')).toMatchObject({ status: 'skipped', notes: 'Not worth it', privacyEmail: 'support@nuwber.com' });
    expect(byDomain('hireright.com')).toMatchObject({
      name: 'My Find',
      isCustom: true,
      notes: 'Found by me',
      requiresId: true,
      removalTier: 'sensitive',
    });
  });

  it('keeps a known privacy address when the registry has none', async () => {
    sites.respond = serveRegistry({ ...RAW, domain: 'acxiom.com', opt_out_email: null });
    await service.syncBrokerRegistry();
    expect(byDomain('acxiom.com')).toMatchObject({ privacyEmail: 'privacy@acxiom.com', registrySource: REGISTRY_REPO });
  });

  it('downloads the current registry by default', async () => {
    sites.respond = serveRegistry(RAW, { broken: true }, { ...RAW, domain: 'spokeo.com' });
    const result = await service.syncBrokerRegistry();
    expect(sites.requests).toEqual([REGISTRY_RAW_URL, REGISTRY_MANIFEST_URL]);
    expect(result).toMatchObject({
      source: 'github',
      usedFallback: false,
      addedCount: 1,
      updatedCount: 1,
      skippedCount: 1,
      totalBrokers: 66,
    });
    expect(result.summary).toMatch(/from GitHub.*1 added, 1 updated.*1 unreadable entry left out/);
    expect(service.getRegistrySyncStatus()).toMatchObject({ source: 'github', sourceUrl: REGISTRY_RAW_URL, usedFallback: false });
  });

  it.each<[string, () => Response | Promise<Response>, RegExp]>([
    ['the network is down', () => Promise.reject(new TypeError('fetch failed')), /fetch failed/],
    ['GitHub answers with an error', () => new Response('Not found', { status: 404 }), /HTTP 404/],
    ['the answer is not JSON', () => new Response('<html>Sign in to this network</html>'), /GitHub could not be used/],
    ['the answer is not a registry', () => Response.json({ message: 'moved' }), /expected format/],
  ])('falls back to the bundled copy when %s, and says so', async (_case, respond, reason) => {
    sites.respond = respond;
    const result = await service.syncBrokerRegistry({ source: 'github' });
    expect(result).toMatchObject({ source: 'bundled', usedFallback: true });
    expect(result.addedCount).toBeGreaterThan(500);
    expect(result.summary).toMatch(/bundled offline copy/);
    expect(result.summary).toMatch(reason);
    expect(service.getRegistrySyncStatus()).toMatchObject({ source: 'bundled', usedFallback: true });
  });

  it('refuses an unknown source', async () => {
    await expect(service.syncBrokerRegistry({ source: 'elsewhere' as 'github' })).rejects.toThrow(ValidationError);
  });

  it('opens the opt-out page from the registry, and the known one without it', async () => {
    const known = getBrokerLinks({ domain: 'spokeo.com' }).optOutUrl;
    expect(getBrokerLinks({ domain: 'spokeo.com', optOutUrl: 'https://example.com/new' }).optOutUrl).toBe('https://example.com/new');
    sites.respond = serveRegistry(RAW, { ...RAW, domain: 'spokeo.com', opt_out_url: '<verify: page>' });
    await service.syncBrokerRegistry();
    expect(service.getBrokerDetail('brk_example.com').optOutUrl).toBe('https://example.com/opt-out');
    expect(service.getBrokerDetail('brk_spokeo').optOutUrl).toBe(known);
  });

  it('goes back to the starter brokers after a reset', async () => {
    await service.syncBrokerRegistry({ source: 'bundled' });
    service.resetToFresh();
    expect(service.listBrokers()).toHaveLength(65);
    expect(service.getRegistrySyncStatus()).toMatchObject({ lastSyncedAt: null, registryBrokers: 0 });
  });

  it('leaves the instructions out of reports', async () => {
    await service.syncBrokerRegistry({ source: 'bundled' });
    const { brokers } = JSON.parse(service.exportReport('json').content) as PrivacyReport;
    expect(brokers.length).toBeGreaterThan(600);
    expect(brokers.every((b) => b.instructionsMd === undefined)).toBe(true);
  });
});

describe('upgrading version 3', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cloaked-registry-test-'));
  });
  // The outer afterEach has not run yet, and Windows cannot delete an open file.
  afterEach(() => {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps every row, and can sync afterwards', async () => {
    const dbPath = join(dir, 'cloaked.db');
    service.close();
    service = create({ dbPath, seedMode: 'demo' });
    service.updateBroker('brk_spokeo', { notes: 'Took two tries' });
    const state = () => [service.getProfile(), service.listBrokers(), service.listAliases(), service.getBrokerDetail('brk_spokeo').events];
    const before = state();
    service.close();

    // A current database without what versions 4 to 8 added is what version 3 left behind.
    const db = new DatabaseSync(dbPath);
    removeV6(db);
    db.exec('DROP TABLE registry_sync_state; DROP TABLE safety_settings;');
    for (const column of [
      'opt_out_url', 'instructions_md', 'requires_captcha', 'requires_id', 'requires_phone', 'charges_fee', 'last_verified_at', 'registry_source',
    ]) {
      db.exec(`ALTER TABLE brokers DROP COLUMN ${column};`);
    }
    db.exec('PRAGMA user_version = 3;');
    db.close();

    service = create({ dbPath });
    expect(state()).toEqual(before);
    const check = new DatabaseSync(dbPath, { readOnly: true });
    expect(check.prepare('PRAGMA user_version').get()).toEqual({ user_version: 8 });
    check.close();

    await service.syncBrokerRegistry({ source: 'bundled' });
    expect(byDomain('spokeo.com')).toMatchObject({ status: 'removed', notes: 'Took two tries', registrySource: REGISTRY_REPO });
  });
});
