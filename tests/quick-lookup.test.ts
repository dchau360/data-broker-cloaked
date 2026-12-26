import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BROKER_CATALOG, getBrokerLinks } from '../core/catalog';
import { ValidationError } from '../core/schemas';
import { CloakedService, ConflictError } from '../core/service';
import type { LookupKind } from '../shared/types';
import { type FakeSites, fakeSites, page } from './fixtures/fake-sites';

let service: CloakedService;
let sites: FakeSites;
beforeEach(() => {
  sites = fakeSites();
  service = new CloakedService({ dbPath: ':memory:', fetchImpl: sites.fetchImpl });
});
afterEach(() => service.close());

const PHONE = '+1 (415) 555-0142';
const VALUES: Record<LookupKind, string> = {
  phone: PHONE,
  email: 'sam@example.com',
  name: 'Sam Rivera',
  address: '9 Elm Street, Austin, TX 78701',
};
const KINDS = Object.keys(VALUES) as LookupKind[];

describe('single-identifier profiles', () => {
  it.each([
    { phones: [VALUES.phone] },
    { emails: [VALUES.email] },
    { fullName: VALUES.name },
    { addresses: [VALUES.address] },
  ])('accepts %o alone', async (input) => {
    expect(service.updateProfile(input)).toMatchObject({ ...input, isConfigured: true, isDemo: false });
    sites.respond = () => page(Object.values(VALUES).join(' | '));
    expect((await service.runExposureScan()).newExposures.length).toBeGreaterThan(0);
  });

  it('refuses a profile without any identifier, new or emptied', () => {
    expect(() => service.updateProfile({ dob: '1990-01-01' })).toThrow(ValidationError);
    expect(service.getProfile().isConfigured).toBe(false);
    service.updateProfile({ fullName: 'Sam Rivera', phones: [PHONE] });
    expect(service.updateProfile({ fullName: '' }).fullName).toBe('');
    expect(() => service.updateProfile({ phones: [] })).toThrow(ValidationError);
    expect(service.getProfile().phones).toEqual([PHONE]);
  });

  it.each(KINDS)('writes a letter that identifies the sender by %s', (kind) => {
    service.quickLookup({ kind, value: VALUES[kind], saveToProfile: true });
    for (const { id } of service.listBrokers()) {
      const { optOutLetter } = service.getBrokerDetail(id);
      expect(optOutLetter).not.toMatch(/undefined|null|\[Your|(From|Full name): *\n/);
      const [, details] = optOutLetter.split('process this request:');
      expect(details).toContain(VALUES[kind]);
      expect(optOutLetter.includes('Full name:')).toBe(kind === 'name');
    }
  });

  it('previews only what was entered, and names the report by it', async () => {
    service.quickLookup({ kind: 'phone', value: PHONE, saveToProfile: true });
    sites.respond = () => page(Object.values(VALUES).join(' | '));
    await service.runExposureScan();
    const [listed] = service.listBrokers({ status: 'exposed' });
    expect(listed!.exposedDataPreview).toEqual({ 'Phone Number': '+1 (415) 555-••42' });
    expect(service.exportReport('html').content).toContain(`Prepared for ${PHONE}`);
  });
});

describe('quickLookup', () => {
  it.each(KINDS)('groups the brokers that index a %s, without saving', (kind) => {
    const before = [service.getProfile(), service.listBrokers()];
    const result = service.quickLookup({ kind, value: VALUES[kind] });
    expect(result).toMatchObject({ kind, value: VALUES[kind], savedToProfile: false });
    expect(result.basicBrokers.length + result.sensitiveBrokers.length).toBe(result.totalMatched);
    expect(result.basicBrokers.every((b) => b.removalTier === 'basic')).toBe(true);
    expect(result.sensitiveBrokers.every((b) => b.removalTier === 'sensitive')).toBe(true);
    expect(result.totalMatched).toBeGreaterThan(0);
    expect(result.totalMatched).toBeLessThan(65);
    expect(Object.keys(result.links)).toHaveLength(result.totalMatched);
    expect([service.getProfile(), service.listBrokers()]).toEqual(before);
  });

  it('matches phone numbers to people search, background check and B2B brokers', () => {
    const { basicBrokers, sensitiveBrokers } = service.quickLookup({ kind: 'phone', value: PHONE });
    expect(new Set([...basicBrokers, ...sensitiveBrokers].map((b) => b.category))).toEqual(
      new Set(['people_search', 'background_check', 'b2b_leadgen']),
    );
  });

  it('saves the value without contacting or judging any broker', () => {
    const result = service.quickLookup({ kind: 'phone', value: PHONE, saveToProfile: true });
    expect(service.getProfile()).toMatchObject({ isConfigured: true, fullName: '', phones: [PHONE] });
    expect(service.listBrokers({ status: 'unscanned' })).toHaveLength(65);
    expect(result.basicBrokers.every((b) => b.status === 'unscanned' && b.hasPublicSearch !== undefined)).toBe(true);
    expect(sites.requests).toEqual([]);
    expect(service.getMonitoringSettings().lastFullScanAt).toBeNull();
  });

  it('does not add a value twice, whatever its format', () => {
    for (const value of [PHONE, '415-555-0142', '14155550142']) {
      service.quickLookup({ kind: 'phone', value, saveToProfile: true });
    }
    service.quickLookup({ kind: 'email', value: 'Sam@Example.com', saveToProfile: true });
    service.quickLookup({ kind: 'email', value: 'sam@example.com', saveToProfile: true });
    expect(service.getProfile()).toMatchObject({ phones: [PHONE], emails: ['Sam@Example.com'] });
  });

  it('keeps the current name and records another one as a former name', () => {
    service.quickLookup({ kind: 'name', value: 'Sam Rivera', saveToProfile: true });
    service.quickLookup({ kind: 'name', value: 'Sam Ortiz', saveToProfile: true });
    expect(service.getProfile()).toMatchObject({ fullName: 'Sam Rivera', formerNames: ['Sam Ortiz'] });
  });

  it('never mixes a value into the demo data', () => {
    service.loadDemoData();
    const before = service.getProfile();
    expect(() => service.quickLookup({ kind: 'phone', value: PHONE, saveToProfile: true })).toThrow(ConflictError);
    expect(service.getProfile()).toEqual(before);
    expect(service.quickLookup({ kind: 'phone', value: PHONE }).totalMatched).toBeGreaterThan(0);
  });

  it.each([
    ['phone', '555-01'],
    ['phone', 'call me maybe'],
    ['email', 'sam@'],
    ['name', '   '],
    ['address', ''],
  ] as [LookupKind, string][])('rejects the %s "%s"', (kind, value) => {
    expect(() => service.quickLookup({ kind, value, saveToProfile: true })).toThrow(ValidationError);
    expect(service.getProfile().isConfigured).toBe(false);
  });
});

describe('getBrokerLinks', () => {
  it('gives every broker valid https links on every kind of lookup', () => {
    for (const broker of BROKER_CATALOG) {
      for (const query of [undefined, ...KINDS.map((kind) => ({ kind, value: VALUES[kind] }))]) {
        for (const url of Object.values(getBrokerLinks(broker, query))) {
          expect(new URL(url).protocol, url).toBe('https:');
          expect(url).not.toMatch(/undefined|\s/);
        }
      }
    }
  });

  it('searches for the identifier where the site supports it, and falls back otherwise', () => {
    const link = (domain: string, kind: LookupKind, value: string) => getBrokerLinks({ domain }, { kind, value }).lookupUrl;
    expect(link('whitepages.com', 'phone', PHONE)).toBe('https://www.whitepages.com/phone/1-415-555-0142');
    expect(link('whitepages.com', 'phone', '+44 20 7946 0958')).toBe('https://whitepages.com');
    expect(link('thatsthem.com', 'email', 'a&b@example.com')).toBe('https://thatsthem.com/email/a%26b%40example.com');
    expect(link('spokeo.com', 'name', 'Sam / Rivera')).toBe('https://www.spokeo.com/Sam-Rivera');
    expect(getBrokerLinks({ domain: 'example.org' })).toEqual({
      lookupUrl: 'https://example.org',
      optOutUrl: 'https://example.org',
    });
  });

  it('picks the best search for a profile, by what the site supports', () => {
    const link = (domain: string) => getBrokerLinks({ domain }, service.getProfile()).lookupUrl;
    service.updateProfile({ phones: ['+44 20 7946 0958', PHONE] });
    expect(link('truepeoplesearch.com')).toBe('https://www.truepeoplesearch.com/resultphone?phoneno=415-555-0142');
    service.updateProfile({ fullName: 'Sam Rivera' });
    expect(link('truepeoplesearch.com')).toBe('https://www.truepeoplesearch.com/results?name=Sam%20Rivera');
    // Searches by phone only.
    expect(link('411.com')).toBe('https://www.411.com/phone/1-415-555-0142');
    expect(link('radaris.com')).toBe('https://radaris.com');
  });

  it('adds the links to the broker details', () => {
    service.updateProfile({ phones: [PHONE] });
    expect(service.getBrokerDetail('brk_whitepages')).toMatchObject({
      lookupUrl: 'https://www.whitepages.com/phone/1-415-555-0142',
      optOutUrl: 'https://www.whitepages.com/suppression-requests',
    });
  });
});

describe('sensitive brokers waiting for a verification', () => {
  it('can be submitted again only with confirmation, or skipped', () => {
    service.loadDemoData();
    expect(() => service.requestRemoval('brk_whitepages')).toThrow(/requires private info/);
    expect(service.requestRemoval('brk_whitepages', { confirmSensitiveSharing: true }).status).toBe('queued');
    expect(service.skipBroker('brk_radaris').status).toBe('skipped');
  });
});
