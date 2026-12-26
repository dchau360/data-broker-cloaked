import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BROKER_CATALOG } from '../core/catalog';
import { AUDITED_PARENT_PORTALS, checkDomainTrust, detectParkedOrForSale, mayAutoFill, parkedPageWarning, rootDomain } from '../core/domain-trust';
import { REGISTRY_MANIFEST_URL, REGISTRY_RAW_URL } from '../core/registry-sync';
import { ValidationError } from '../core/schemas';
import { CloakedService, ConflictError, NotFoundError } from '../core/service';
import type { DataBroker, SafetySettings } from '../shared/types';
import { removeV6, removeV7, statusWithoutV6, withoutV6 } from './fixtures/downgrade';
import { serveRegistry } from './fixtures/fake-registry';
import { type FakeSites, fakeSites, page } from './fixtures/fake-sites';

const EMAIL = 'sam@example.com';
const DEFAULTS: SafetySettings = {
  strictDomainMatch: true,
  confirmedListingsOnly: true,
  openHomepageFirst: false,
  useAliasForOptOuts: false,
  optOutAliasId: null,
  previewRegistryDiff: true,
  autoFillOnGuidedLoad: true,
};
const SMTP = { enabled: true, host: 'smtp.example.com', port: 465, secure: true, username: 'sam', fromEmail: EMAIL };

let sites: FakeSites;
let service: CloakedService;
let clock: number;

const create = (dbPath = ':memory:', seedMode?: 'demo') =>
  new CloakedService({ dbPath, seedMode, now: () => new Date(clock), fetchImpl: sites.fetchImpl });
const broker = (id: string): DataBroker => service.getBrokerDetail(id).broker;
const expose = (id: string) => service.recordManualCheck(id, { verdict: 'exposed' });

beforeEach(() => {
  clock = Date.parse('2026-03-10T12:00:00.000Z');
  sites = fakeSites();
  service = create();
  service.updateProfile({ fullName: 'Sam Rivera', emails: [EMAIL], phones: ['+1 415 555 0137'] });
});
afterEach(() => service.close());

describe('rootDomain', () => {
  it.each([
    ['spokeo.com', 'spokeo.com'],
    ['www.Spokeo.COM', 'spokeo.com'],
    ['a.b.c.spokeo.com.', 'spokeo.com'],
    ['https://user@www.spokeo.com:8443/optout?x=a@b.com#c', 'spokeo.com'],
    ['privacy@mail.spokeo.com', 'spokeo.com'],
    ['www.example.co.uk', 'example.co.uk'],
    ['privacy@mail.example.com.au', 'example.com.au'],
    ['example.co.jp', 'example.co.jp'],
    ['rocketreach.co', 'rocketreach.co'],
    ['www.idm.us.com', 'idm.us.com'],
    ['mine.github.io', 'mine.github.io'],
    // The host is what counts, not what is made to look like one.
    ['https://spokeo.com@evil.example/', 'evil.example'],
    ['https://evil.example/@spokeo.com', 'evil.example'],
    ['https://evil.example\\@spokeo.com', 'evil.example'],
    ['evil.example/@spokeo.com', 'evil.example'],
    ['"a@spokeo.com"@evil.example', 'evil.example'],
    ['https://192.168.10.20/', '192.168.10.20'],
    ['', ''],
    ['not a host', ''],
  ])('takes %j to %j', (input, expected) => {
    expect(rootDomain(input)).toBe(expected);
  });
});

describe('checkDomainTrust', () => {
  it('trusts the broker’s own domain and its subdomains', () => {
    const target = { url: 'https://optout.spokeo.com/form', email: 'privacy@mail.spokeo.com' };
    expect(checkDomainTrust('www.spokeo.com', target)).toEqual({
      trusted: true,
      urlMismatch: false,
      emailMismatch: false,
      urlHost: 'optout.spokeo.com',
      emailDomain: 'mail.spokeo.com',
    });
    // A subsidiary under its parent's domain.
    expect(checkDomainTrust('risk.lexisnexis.com', { url: 'https://optout.lexisnexis.com/' }).trusted).toBe(true);
  });

  it('tells companies under a country’s second level apart', () => {
    expect(checkDomainTrust('findmypast.co.uk', { url: 'https://www.findmypast.co.uk/privacy' }).trusted).toBe(true);
    expect(checkDomainTrust('findmypast.co.uk', { url: 'https://harvester.co.uk/privacy' }).trusted).toBe(false);
    expect(checkDomainTrust('broker.com.au', { email: 'privacy@harvester.com.au' }).trusted).toBe(false);
  });

  it('tells sites on a shared host apart', () => {
    expect(checkDomainTrust('broker.github.io', { url: 'https://harvester.github.io/' }).trusted).toBe(false);
  });

  it.each(AUDITED_PARENT_PORTALS)('trusts the audited portal %s', (portal) => {
    expect(checkDomainTrust('truthfinder.com', { url: `https://privacy.${portal}/login` })).toMatchObject({
      trusted: true,
      matchedPortal: rootDomain(portal),
    });
    expect(checkDomainTrust('truthfinder.com', { email: `privacy@${portal}` }).trusted).toBe(true);
  });

  it.each([
    'https://spokeo.com.optout-center.net/',
    'https://spokeo-optout.com/',
    'https://spoke0.com/',
    'https://notspokeo.com/',
    'https://spokeo.co/',
    'https://spokeo.com@evil.example/',
    'https://evil.example/spokeo.com/optout',
    'https://fakepeopleconnect.us/',
    'https://peopleconnect.us.evil.example/',
    // A Cyrillic o.
    'https://spоkeo.com/',
    'https://203.0.113.7/',
    'not a link',
  ])('flags the link %s', (url) => {
    const result = checkDomainTrust('spokeo.com', { url, email: 'privacy@spokeo.com' });
    expect(result).toMatchObject({ trusted: false, urlMismatch: true, emailMismatch: false });
    expect(result.warning).toContain('spokeo.com, but the opt-out link goes to');
  });

  it.each(['privacy@spokeo.com.evil.example', 'spokeo.com@gmail.com', 'privacy@spokeo-privacy.org', 'privacy@onetrust.co'])(
    'flags the address %s',
    (email) => {
      expect(checkDomainTrust('spokeo.com', { url: 'https://www.spokeo.com/optout', email })).toMatchObject({
        trusted: false,
        urlMismatch: false,
        emailMismatch: true,
        warning: expect.stringContaining('email address'),
      });
    },
  );

  it('has nothing against a broker without a link or address', () => {
    expect(checkDomainTrust('spokeo.com', {})).toEqual({ trusted: true, urlMismatch: false, emailMismatch: false });
  });
});

describe('safety settings', () => {
  it('start with the safe defaults, and change one at a time', () => {
    expect(service.getSafetySettings()).toEqual(DEFAULTS);
    expect(service.updateSafetySettings({ openHomepageFirst: true })).toEqual({ ...DEFAULTS, openHomepageFirst: true });
    expect(service.updateSafetySettings({ strictDomainMatch: false })).toEqual({
      ...DEFAULTS,
      openHomepageFirst: true,
      strictDomainMatch: false,
    });
    expect(service.getSafetySettings()).toMatchObject({ openHomepageFirst: true, strictDomainMatch: false });
    service.resetToFresh();
    expect(service.getSafetySettings()).toEqual(DEFAULTS);
  });

  it('let the user turn automatic filling off and on again', () => {
    expect(service.updateSafetySettings({ autoFillOnGuidedLoad: false })).toEqual({ ...DEFAULTS, autoFillOnGuidedLoad: false });
    expect(service.getSafetySettings().autoFillOnGuidedLoad).toBe(false);
    // Another change leaves it off.
    expect(service.updateSafetySettings({ openHomepageFirst: true }).autoFillOnGuidedLoad).toBe(false);
    expect(service.updateSafetySettings({ autoFillOnGuidedLoad: true }).autoFillOnGuidedLoad).toBe(true);
    expect(service.getSafetySettings().autoFillOnGuidedLoad).toBe(true);
  });

  it('reject unknown, empty and invalid updates', () => {
    for (const input of [{}, { strict: true }, { strictDomainMatch: 'yes' }]) {
      expect(() => service.updateSafetySettings(input as Partial<SafetySettings>)).toThrow(ValidationError);
    }
    expect(() => service.updateSafetySettings({ optOutAliasId: 'als_none' })).toThrow(NotFoundError);
    expect(service.getSafetySettings()).toEqual(DEFAULTS);
  });
});

describe('strictDomainMatch', () => {
  beforeEach(() => {
    service.saveSmtpSettings(SMTP);
    expose('brk_acxiom');
  });
  const send = [
    ['draft', (to?: string, input?: object) => service.prepareMailtoOptOut('brk_acxiom', to, input)],
    ['SMTP message', (to?: string, input?: object) => service.prepareSmtpOptOut('brk_acxiom', to, input)],
  ] as const;

  it.each(send)('blocks a %s to a foreign domain until the user has verified it', (_name, prepare) => {
    const foreign = 'privacy@acxiom-optout.com';
    expect(prepare().to).toBe('privacy@acxiom.com');
    expect(prepare('ccpa@onetrust.com').to).toBe('ccpa@onetrust.com');
    expect(() => prepare(foreign)).toThrow(ConflictError);
    expect(() => prepare(foreign)).toThrow(/acxiom\.com, but the email address is at acxiom-optout\.com.*verified/);
    expect(() => prepare(foreign, { allowCrossDomain: false })).toThrow(ConflictError);
    expect(prepare(foreign, { allowCrossDomain: true }).to).toBe(foreign);
    service.updateSafetySettings({ strictDomainMatch: false });
    expect(prepare(foreign).to).toBe(foreign);
  });

  it('does not let one confirmation stand in for the other', () => {
    expose('brk_lexisnexis');
    const prepare = (input: object) => service.prepareSmtpOptOut('brk_lexisnexis', 'dpo@evil.example', input);
    expect(() => prepare({ allowCrossDomain: true })).toThrow(/requires private info/);
    expect(() => prepare({ confirmSensitiveSharing: true })).toThrow(/evil\.example/);
    expect(prepare({ allowCrossDomain: true, confirmSensitiveSharing: true }).to).toBe('dpo@evil.example');
  });

  it('reports on the link and address of each broker', async () => {
    expect(service.getBrokerDetail('brk_acxiom').domainTrust).toMatchObject({ trusted: true, emailDomain: 'acxiom.com' });
    expect(service.getBrokerDetail('brk_truthfinder').domainTrust).toMatchObject({ trusted: true, matchedPortal: 'peopleconnect.us' });
    sites.respond = serveRegistry({ name: 'Spokeo', domain: 'spokeo.com', opt_out_url: 'https://spokeo-removal.net/' });
    await service.syncBrokerRegistry();
    expect(service.getBrokerDetail('brk_spokeo').domainTrust).toMatchObject({ trusted: false, urlHost: 'spokeo-removal.net' });
  });
});

describe('confirmedListingsOnly', () => {
  beforeEach(() => service.saveSmtpSettings(SMTP));
  const attempts = (id: string) => [
    () => service.requestRemoval(id),
    () => service.prepareMailtoOptOut(id),
    () => service.prepareSmtpOptOut(id),
    () => service.updateBroker(id, { status: 'queued' }),
  ];

  it.each(['unscanned', 'clear', 'manual_check'] as const)('blocks every opt-out while a broker is %s', (status) => {
    if (status !== 'unscanned') service.updateBroker('brk_acxiom', { status });
    for (const attempt of attempts('brk_acxiom')) {
      expect(attempt).toThrow(ConflictError);
      expect(attempt).toThrow(/^Confirmed Listings Only is enabled — verify/);
    }
    expect(broker('brk_acxiom').status).toBe(status);

    // What the message promises.
    service.updateSafetySettings({ confirmedListingsOnly: false });
    expect(service.prepareMailtoOptOut('brk_acxiom').to).toBe('privacy@acxiom.com');
    expect(service.prepareSmtpOptOut('brk_acxiom').to).toBe('privacy@acxiom.com');
    expect(service.requestRemoval('brk_acxiom').status).toBe('queued');
  });

  it.each(['exposed', 'relisted', 'skipped'] as const)('lets an opt-out through while a broker is %s', (status) => {
    service.updateBroker('brk_acxiom', { status });
    expect(service.prepareMailtoOptOut('brk_acxiom').to).toBe('privacy@acxiom.com');
    expect(service.prepareSmtpOptOut('brk_acxiom').to).toBe('privacy@acxiom.com');
    expect(service.requestRemoval('brk_acxiom').status).toBe('queued');
  });

  it('lets a sensitive broker that waits for the user be requested again', () => {
    service.updateBroker('brk_whitepages', { status: 'action_required' });
    expect(service.requestRemoval('brk_whitepages', { confirmSensitiveSharing: true }).status).toBe('queued');
  });

  it('still needs consent for a sensitive broker when it is off', () => {
    service.updateSafetySettings({ confirmedListingsOnly: false });
    expect(() => service.requestRemoval('brk_radaris')).toThrow(/requires private info/);
  });
});

describe('openHomepageFirst', () => {
  it('opens the home page, and keeps the link on record for reference', () => {
    const before = service.getBrokerDetail('brk_spokeo');
    expect(before.optOutUrl).toBe('https://www.spokeo.com/optout');
    expect(before.registryOptOutUrl).toBe(before.optOutUrl);
    service.updateSafetySettings({ openHomepageFirst: true });
    expect(service.getBrokerDetail('brk_spokeo')).toMatchObject({
      optOutUrl: 'https://spokeo.com',
      registryOptOutUrl: before.registryOptOutUrl,
      lookupUrl: before.lookupUrl,
    });
    const { links } = service.quickLookup({ kind: 'name', value: 'Sam Rivera' });
    expect(links.brk_spokeo!.optOutUrl).toBe('https://spokeo.com');
  });
});

describe('useAliasForOptOuts', () => {
  const alias = (label: string) => {
    clock += 1000;
    return service.createAlias({ label });
  };

  it('puts the alias in letters and emails, and leaves the user’s own addresses out', () => {
    service.updateProfile({ emails: [EMAIL, 'second@example.com'] });
    const chosen = alias('Opt-outs');
    const newest = alias('Newest');
    expect(service.getBrokerDetail('brk_acxiom')).toMatchObject({ usingAliasEmail: false, optOutReplyEmail: EMAIL });

    service.updateSafetySettings({ useAliasForOptOuts: true });
    expect(service.getBrokerDetail('brk_acxiom')).toMatchObject({ usingAliasEmail: true, optOutReplyEmail: newest.email });

    service.updateSafetySettings({ optOutAliasId: chosen.id });
    // A sensitive broker is otherwise given every address in the profile.
    for (const id of ['brk_acxiom', 'brk_lexisnexis']) {
      const { optOutLetter, usingAliasEmail } = service.getBrokerDetail(id);
      const payload = service.getEmailOptOutPayload(id);
      expect(usingAliasEmail).toBe(true);
      expect(payload).toMatchObject({ usingAliasEmail: true, optOutReplyEmail: chosen.email });
      for (const text of [optOutLetter, payload.body, decodeURIComponent(payload.mailtoUrl)]) {
        expect(text).toContain(`Contact email for this request: ${chosen.email}`);
        expect(text).toContain('Full name: Sam Rivera');
        expect(text).not.toContain('@example.com');
      }
    }
  });

  it('does not name the sender by their own address either', () => {
    service.updateProfile({ fullName: '' });
    expect(service.getBrokerDetail('brk_acxiom').optOutLetter).toContain(EMAIL);
    alias('Opt-outs');
    service.updateSafetySettings({ useAliasForOptOuts: true });
    const { optOutLetter } = service.getBrokerDetail('brk_acxiom');
    expect(optOutLetter).toContain('The person with the phone number +1 415 555 0137');
    expect(optOutLetter).not.toContain(EMAIL);
  });

  it('uses the profile address without an active alias, and forgets a deleted one', () => {
    service.updateSafetySettings({ useAliasForOptOuts: true });
    expect(service.getEmailOptOutPayload('brk_acxiom')).toMatchObject({ usingAliasEmail: false, optOutReplyEmail: EMAIL });

    const other = alias('Other');
    const chosen = alias('Chosen');
    service.updateSafetySettings({ optOutAliasId: chosen.id });
    service.updateAlias(chosen.id, { status: 'burned' });
    expect(service.getBrokerDetail('brk_acxiom').optOutReplyEmail).toBe(other.email);
    expect(() => service.updateSafetySettings({ optOutAliasId: chosen.id })).toThrow(/Choose an active alias/);
    service.deleteAlias(chosen.id);
    expect(service.getSafetySettings()).toMatchObject({ useAliasForOptOuts: true, optOutAliasId: null });
  });
});

describe('previewRegistrySync', () => {
  const entry = (domain: string, extra: object = {}) => ({ name: domain, domain, category: 'people_search', ...extra });
  const serve = (...brokers: object[]) => {
    sites.respond = serveRegistry(...brokers);
  };

  it('finds what would be added and changed, flags foreign domains, and saves nothing', async () => {
    serve(
      entry('new-broker.com', { opt_out_url: 'https://new-broker.com/optout' }),
      entry('trap.com', { opt_out_url: 'https://harvester.example/form', opt_out_email: 'privacy@trap.com' }),
      entry('intelius.com', { opt_out_url: 'https://suppression.peopleconnect.us/other' }),
      entry('spokeo.com', { opt_out_url: 'https://spokeo-removal.net/' }),
      entry('acxiom.com', { opt_out_email: 'privacy@acxiom-optout.com' }),
    );
    const state = () => [service.listBrokers(), service.getRegistrySyncStatus(), service.getOverview()];
    const before = state();
    const preview = await service.previewRegistrySync();
    expect(state()).toEqual(before);
    expect(sites.requests).toEqual([REGISTRY_RAW_URL, REGISTRY_MANIFEST_URL]);

    expect(preview).toMatchObject({ usedFallback: false, totalInRegistry: 5, addedCount: 2, updatedCount: 3, unchangedCount: 0 });
    expect(preview.sampleAdded).toEqual([
      { domain: 'new-broker.com', name: 'new-broker.com', category: 'people_search', removalTier: 'basic' },
      { domain: 'trap.com', name: 'trap.com', category: 'people_search', removalTier: 'basic' },
    ]);
    expect(preview.urlChanges).toEqual([
      {
        domain: 'intelius.com',
        name: 'Intelius',
        oldUrl: 'https://suppression.peopleconnect.us/login',
        newUrl: 'https://suppression.peopleconnect.us/other',
      },
      {
        domain: 'spokeo.com',
        name: 'Spokeo',
        oldUrl: 'https://www.spokeo.com/optout',
        newUrl: 'https://spokeo-removal.net/',
        crossDomainWarning: expect.stringContaining('spokeo-removal.net'),
      },
    ]);
    expect(preview.emailChanges).toEqual([
      {
        domain: 'acxiom.com',
        name: 'Acxiom',
        oldEmail: 'privacy@acxiom.com',
        newEmail: 'privacy@acxiom-optout.com',
        crossDomainWarning: expect.stringContaining('acxiom-optout.com'),
      },
    ]);
    // Swapped links of known brokers come first.
    expect(preview.crossDomainFlags).toEqual([
      expect.objectContaining({ domain: 'spokeo.com', optOutUrl: 'https://spokeo-removal.net/', isNew: false }),
      expect.objectContaining({ domain: 'acxiom.com', privacyEmail: 'privacy@acxiom-optout.com', isNew: false }),
      expect.objectContaining({ domain: 'trap.com', optOutUrl: 'https://harvester.example/form', isNew: true }),
    ]);
    expect(preview.crossDomainFlags.at(-1)).not.toHaveProperty('privacyEmail');
  });

  it('matches what the sync then does, and finds nothing new afterwards', async () => {
    const preview = await service.previewRegistrySync({ source: 'bundled' });
    expect(preview.sampleAdded).toHaveLength(25);
    const result = await service.syncBrokerRegistry({ source: 'bundled', expectedFingerprint: preview.fingerprint });
    expect(result.addedCount).toBe(preview.addedCount);
    expect(result.updatedCount).toBe(preview.updatedCount + preview.unchangedCount);
    expect(await service.previewRegistrySync({ source: 'bundled' })).toMatchObject({
      addedCount: 0,
      updatedCount: 0,
      unchangedCount: preview.totalInRegistry,
      urlChanges: [],
      emailChanges: [],
      crossDomainFlags: [],
    });
  });

  it('says when it had to use the bundled copy', async () => {
    sites.respond = () => new Response('', { status: 503 });
    expect(await service.previewRegistrySync()).toMatchObject({ usedFallback: true, addedCount: 542 });
  });

  it('refuses to apply a registry that changed after the preview', async () => {
    serve(entry('new-broker.com'));
    const { fingerprint } = await service.previewRegistrySync();
    serve(entry('new-broker.com'), entry('late-addition.com'));
    await expect(service.syncBrokerRegistry({ expectedFingerprint: fingerprint })).rejects.toThrow(/Preview the changes again/);
    expect(service.listBrokers()).toHaveLength(65);
  });
});

describe('a registry sync', () => {
  it('never makes a sensitive broker basic, and keeps what it asks for', async () => {
    const sensitive = service.listBrokers({ removalTier: 'sensitive' });
    await service.syncBrokerRegistry({ source: 'bundled' });
    for (const b of sensitive) {
      const after = broker(b.id);
      expect(after.removalTier, b.id).toBe('sensitive');
      expect(after.requiredInfoToRemove.length, b.id).toBeGreaterThan(0);
    }
    for (const id of ['brk_radaris', 'brk_beenverified', 'brk_lexisnexis', 'brk_corelogic', 'brk_equifax-marketing', 'brk_zoominfo']) {
      expect(broker(id).removalTier, id).toBe('sensitive');
    }
  });

  it('holds back a downgrade but applies an upgrade', async () => {
    const { requiredInfoToRemove, sharingRiskNote } = BROKER_CATALOG.find((b) => b.id === 'brk_radaris')!;
    sites.respond = serveRegistry(
      { name: 'Radaris', domain: 'radaris.com', required_fields: ['email'], opt_out_url: 'https://radaris.com/new' },
      { name: 'Spokeo', domain: 'spokeo.com', id_required: true },
    );
    await service.syncBrokerRegistry();
    expect(broker('brk_radaris')).toMatchObject({
      removalTier: 'sensitive',
      requiredInfoToRemove,
      sharingRiskNote,
      optOutUrl: 'https://radaris.com/new',
    });
    expect(broker('brk_spokeo')).toMatchObject({ removalTier: 'sensitive', requiredInfoToRemove: ['Government ID'] });
    expose('brk_radaris');
    expect(() => service.requestRemoval('brk_radaris')).toThrow(/requires private info \(.*Phone Verification SMS/);
  });

  it('leaves the Privacy Score alone when it adds 542 unscanned brokers', async () => {
    service.close();
    service = create(':memory:', 'demo');
    const before = service.getOverview();
    const { addedCount } = await service.syncBrokerRegistry({ source: 'bundled' });
    expect(addedCount).toBe(542);
    const after = service.getOverview();
    expect(after.brokersByStatus.unscanned).toBe(542);
    expect(after.privacyScore).toBe(before.privacyScore);
    expect(after.scoreBreakdown.brokerRemoval.score).toBe(before.scoreBreakdown.brokerRemoval.score);
    expect(after.scoreBreakdown.brokerRemoval.explanation).toContain('542 not scanned yet and not counted');
  });

  it('leaves the score alone when only manual checks are left', async () => {
    for (const b of service.listBrokers()) service.updateBroker(b.id, { status: 'manual_check' });
    const before = service.getOverview().privacyScore;
    await service.syncBrokerRegistry({ source: 'bundled' });
    expect(service.getOverview().privacyScore).toBe(before);
  });

  it('gives no credit for brokers while nothing has been scanned', () => {
    expect(service.getOverview().scoreBreakdown.brokerRemoval).toMatchObject({
      score: 0,
      explanation: 'Run an exposure scan to see which brokers list you',
    });
    service.resetToFresh();
    expect(service.getOverview().privacyScore).toBe(0);
  });
});

describe('upgrading', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cloaked-safety-test-'));
  });
  // The outer afterEach has not run yet, and Windows cannot delete an open file.
  afterEach(() => {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('from version 4 keeps every row, and starts with the safe defaults', async () => {
    const dbPath = join(dir, 'cloaked.db');
    service.close();
    service = create(dbPath, 'demo');
    await service.syncBrokerRegistry({ source: 'bundled' });
    service.saveSmtpSettings(SMTP, 'ZW5jcnlwdGVk');
    service.updateBroker('brk_spokeo', { notes: 'Took two tries' });
    const state = () => [
      service.getProfile(),
      service.listBrokers().map(withoutV6),
      service.listAliases(),
      service.listBreaches(),
      service.getSmtpSettings(),
      statusWithoutV6(service.getRegistrySyncStatus()),
      service.getMonitoringSettings(),
      service.getCallGuardOverview(),
      service.getBrokerDetail('brk_spokeo').events,
    ];
    const before = state();
    service.close();

    // A current database without what versions 5 to 8 added is what version 4 left behind.
    const db = new DatabaseSync(dbPath);
    removeV6(db);
    db.exec('DROP TABLE safety_settings; PRAGMA user_version = 4;');
    db.close();

    service = create(dbPath);
    expect(state()).toEqual(before);
    expect(service.getSafetySettings()).toEqual(DEFAULTS);
    const check = new DatabaseSync(dbPath, { readOnly: true });
    expect(check.prepare('PRAGMA user_version').get()).toEqual({ user_version: 8 });
    check.close();

    // Saved for good, and visible to the next process.
    service.updateSafetySettings({ openHomepageFirst: true });
    service.close();
    service = create(dbPath);
    expect(service.getSafetySettings()).toEqual({ ...DEFAULTS, openHomepageFirst: true });
  });

  it('from version 6 keeps the saved options, and turns automatic filling on', () => {
    const dbPath = join(dir, 'cloaked.db');
    service.close();
    service = create(dbPath);
    const saved = service.updateSafetySettings({
      strictDomainMatch: false,
      confirmedListingsOnly: false,
      openHomepageFirst: true,
      useAliasForOptOuts: true,
      previewRegistryDiff: false,
      autoFillOnGuidedLoad: false,
    });
    service.close();

    const db = new DatabaseSync(dbPath);
    removeV7(db);
    expect(db.prepare('SELECT * FROM safety_settings').get()).not.toHaveProperty('auto_fill_on_guided_load');
    db.close();

    service = create(dbPath);
    expect(service.getSafetySettings()).toEqual({ ...saved, autoFillOnGuidedLoad: true });
    const check = new DatabaseSync(dbPath, { readOnly: true });
    expect(check.prepare('PRAGMA user_version').get()).toEqual({ user_version: 8 });
    check.close();

    // Saved for good, so the next start does not turn it on again.
    service.updateSafetySettings({ autoFillOnGuidedLoad: false });
    service.close();
    service = create(dbPath);
    expect(service.getSafetySettings()).toEqual(saved);
  });
});

const PARKED_URL = 'https://forsale.godaddy.com/forsale/www.411locate.com';

/** The response of a site at `url`, which is where a redirect ends up. */
const at = (url: string, response: Response): Response => Object.defineProperty(response, 'url', { value: url });

describe('detectParkedOrForSale', () => {
  it('recognizes the marketplace that 411locate.com redirected to', () => {
    expect(detectParkedOrForSale(PARKED_URL)).toEqual({
      isParked: true,
      host: 'forsale.godaddy.com',
      reason: expect.stringContaining('forsale.godaddy.com'),
    });
    expect(parkedPageWarning(PARKED_URL)).toBe('This URL redirected to a domain-for-sale / parked page (forsale.godaddy.com).');
  });

  it.each([
    'dan.com',
    'WWW.Sedo.com',
    'https://www.hugedomains.com/domain_profile.cfm?d=example.com',
    'http://ww1.sedoparking.com/',
    'https://www.godaddy.com/forsale/example.com',
    'godaddy.com/domainsearch/find?domainToCheck=example.com',
  ])('takes %s for a parked page', (url) => {
    expect(detectParkedOrForSale(url).isParked).toBe(true);
  });

  it.each([
    'https://www.411locate.com/',
    'https://www.godaddy.com/legal/agreements/privacy-policy',
    'https://www.godaddy.com/forsale-tips',
    'https://notdan.com/',
    'https://jordan.com/',
    'https://dan.com.example.org/',
    'https://forsale.godaddy.com@example.org/',
    'https://example.org/?next=https://dan.com/',
    'not a host',
    '',
  ])('leaves %j alone', (url) => {
    expect(detectParkedOrForSale(url).isParked).toBe(false);
    expect(parkedPageWarning(url)).toBeUndefined();
  });

  it('reads the text of a page when it is given', () => {
    const url = 'https://411locate.com/';
    for (const text of ['411locate.com — This domain\n is FOR SALE!', 'Buy this domain today', 'Notice: this domain has expired.']) {
      expect(detectParkedOrForSale(url, text), text).toMatchObject({ isParked: true, host: '411locate.com' });
    }
    expect(detectParkedOrForSale(url, 'Search 200 million people')).toEqual({ isParked: false, host: '411locate.com' });
  });
});

describe('mayAutoFill', () => {
  it.each([
    ['the broker’s own page', 'https://www.spokeo.com/optout', true, true],
    ['an audited portal', 'https://privacyportal.onetrust.com/webform/1', true, true],
    ['a page without encryption', 'http://www.spokeo.com/optout', false, false],
    ['a parked domain', PARKED_URL, false, false],
    ['another domain', 'https://spokeo-optout.example.org/', false, true],
    ['a look-alike address', 'https://spokeo.com@example.org/', false, true],
    ['an empty page', 'about:blank', false, false],
    ['no page', '', false, false],
  ])('on %s', (_case, url, whenStrict, otherwise) => {
    expect(mayAutoFill('spokeo.com', url, true)).toBe(whenStrict);
    expect(mayAutoFill('spokeo.com', url, false)).toBe(otherwise);
  });
});

describe('a parked domain', () => {
  const checkLink = async () => (await service.checkOptOutLinks({ brokerIds: ['brk_spokeo'] })).results[0]!;

  it.each([
    ['works', () => page('Get this domain')],
    ['has a bot check', () => page('<div class="g-recaptcha"></div>', { status: 403 })],
  ])('makes the link broken when it redirects to a marketplace whose page %s', async (_case, respond) => {
    sites.respond = () => at(PARKED_URL, respond());
    const linkRedirectWarning =
      'Redirected to domain-for-sale / parked host (forsale.godaddy.com) — broker may be defunct';
    expect(await checkLink()).toMatchObject({ linkStatus: 'broken', linkFinalUrl: PARKED_URL, linkRedirectWarning });
    expect(broker('brk_spokeo')).toMatchObject({ linkStatus: 'broken', linkRedirectWarning });
    expect(await service.checkOptOutLinks({ brokerIds: ['brk_spokeo'] })).toMatchObject({
      brokenCount: 1,
      redirectCount: 0,
      untrustedRedirectCount: 0,
    });
  });

  it('makes the link broken when the page on the same domain says so', async () => {
    sites.respond = () => page('<h1>This domain is <b>for sale</b></h1>');
    expect(await checkLink()).toMatchObject({
      linkStatus: 'broken',
      linkRedirectWarning: expect.stringMatching(/parked or for sale .*broker may be defunct/),
    });
  });

  it('is reported by a live check instead of a bot check', async () => {
    const respond = () => page('<div class="g-recaptcha"></div>', { status: 403 });
    sites.respond = () => at(PARKED_URL, respond());
    await service.rescanBroker('brk_spokeo');
    expect(broker('brk_spokeo')).toMatchObject({
      status: 'manual_check',
      lastCheckOutcome: 'unreachable',
      lastCheckNote: expect.stringContaining('Domain appears parked or for sale (forsale.godaddy.com)'),
    });
  });

  it('is not assumed because of an advert on a page that lists the user', async () => {
    sites.respond = () => page('Sam Rivera, (415) 555-0137. Buy this domain');
    expect((await service.rescanBroker('brk_spokeo')).broker.status).toBe('exposed');
  });
});

describe('the verdict defunct', () => {
  const ID = 'brk_spokeo';
  const markDefunct = (id = ID) => service.recordManualCheck(id, { verdict: 'defunct', note: 'Leads to forsale.godaddy.com' });

  it('settles the broker and clears what was open', () => {
    service.recordManualCheck(ID, { verdict: 'exposed', matchedFields: ['Full Name'] });
    service.requestRemoval(ID);
    const marked = markDefunct();
    expect(marked).toMatchObject({
      status: 'defunct',
      exposedFields: [],
      exposedDataPreview: {},
      lastCheckOutcome: 'user_verified',
      lastCheckNote: 'Leads to forsale.godaddy.com',
    });
    for (const key of ['requestSentAt', 'estimatedCompletionAt', 'nextRecheckDueAt', 'pageChangeSummary'] as const) {
      expect(marked[key], key).toBeUndefined();
    }
    expect(broker(ID)).toEqual(marked);
    expect(service.getBrokerDetail(ID).events[0]).toMatchObject({
      eventType: 'status_changed',
      title: 'Marked defunct / parked',
      description: expect.stringContaining('forsale.godaddy.com'),
    });
  });

  it('ignores fields that are said to be exposed', () => {
    expect(service.recordManualCheck(ID, { verdict: 'defunct', matchedFields: ['Full Name'] }).exposedFields).toEqual([]);
  });

  it('counts neither for nor against the score', () => {
    const part = () => service.getOverview().scoreBreakdown.brokerRemoval;
    service.recordManualCheck('brk_acxiom', { verdict: 'removed' });
    expect(part().score).toBe(100);
    expose(ID);
    expect(part().score).toBeLessThan(100);
    markDefunct();
    expect(part()).toMatchObject({ score: 100, explanation: expect.stringContaining('1 of 1 broker no longer') });
    expect(part().explanation).toContain('1 defunct and not counted');
    const { brokersByStatus, brokersByCategory, exposedFieldCounts } = service.getOverview();
    expect(brokersByStatus).toMatchObject({ defunct: 1, removed: 1, exposed: 0 });
    expect(brokersByCategory.people_search).toMatchObject({ open: 0, resolved: 0 });
    expect(exposedFieldCounts).toEqual([]);
  });

  it('keeps the broker out of scans, link checks, bulk removals and the re-check schedule', async () => {
    service.recordManualCheck(ID, { verdict: 'removed' });
    markDefunct();
    const { overdue, dueSoon, upcoming } = service.getRecheckSchedule();
    expect([...overdue, ...dueSoon, ...upcoming]).toEqual([]);

    await service.runExposureScan();
    await service.runRescanCheck();
    await service.checkOptOutLinks({ limit: 5000 });
    expect(sites.requests.length).toBeGreaterThan(0);
    expect(sites.requests.filter((url) => url.includes('spokeo.com'))).toEqual([]);
    expect(broker(ID).status).toBe('defunct');

    expect(service.bulkRemoveExposed()).toMatchObject({ submittedCount: 0 });
    expect(service.bulkRemoveExposed({ brokerIds: [ID] })).toMatchObject({
      submittedCount: 0,
      skipped: [{ brokerId: ID, reason: 'it is marked defunct' }],
    });
  });

  it('holds back every opt-out while only confirmed listings may get one', () => {
    service.updateBroker('brk_acxiom', { status: 'defunct' });
    for (const attempt of [() => service.requestRemoval('brk_acxiom'), () => service.prepareMailtoOptOut('brk_acxiom')]) {
      expect(attempt).toThrow(ConflictError);
      expect(attempt).toThrow(/marked defunct/);
    }
    service.updateSafetySettings({ confirmedListingsOnly: false });
    expect(service.requestRemoval('brk_acxiom').status).toBe('queued');
  });

  it('ends when a rescan by hand finds a listing, or the user changes the status', async () => {
    markDefunct();
    expect((await service.rescanBroker(ID)).broker.status).toBe('defunct');
    sites.respond = () => page('Sam Rivera, (415) 555-0137');
    expect((await service.rescanBroker(ID)).broker.status).toBe('exposed');
    markDefunct();
    expect(service.updateBroker(ID, { status: 'unscanned' }).status).toBe('unscanned');
  });
});
