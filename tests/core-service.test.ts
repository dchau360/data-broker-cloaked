import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BROKER_CATALOG, CUSTOM_REQUIRED_INFO, CUSTOM_SHARING_NOTE } from '../core/catalog';
import { REPORT_DISCLOSURE } from '../core/report';
import { ValidationError } from '../core/schemas';
import { computePrivacyScore } from '../core/score';
import { CloakedService, ConflictError, NotFoundError } from '../core/service';
import {
  BROKER_STATUSES,
  type BrokerStatus,
  type PrivacyReport,
  type ProfileUpdate,
  type ScanProgressEvent,
  type ScoreComponent,
} from '../shared/types';
import { removeV6 } from './fixtures/downgrade';
import { type FakeSites, fakeSites, page } from './fixtures/fake-sites';

const DAY_MS = 86_400_000;
const START = Date.parse('2026-03-10T12:00:00.000Z');

/** Values for `random` that make every simulated chance succeed or fail. */
const ALWAYS = 0;
const NEVER = 0.999;

let clock: number;
let roll: number;
let service: CloakedService;
let sites: FakeSites;

/** Tests run on the demo data unless they call `startFresh`. */
beforeEach(() => {
  clock = START;
  roll = NEVER;
  sites = fakeSites();
  service = new CloakedService({
    dbPath: ':memory:',
    seedMode: 'demo',
    now: () => new Date(clock),
    random: () => roll,
    fetchImpl: sites.fetchImpl,
  });
});
afterEach(() => service.close());

/** Swaps in a new database as a first launch creates it, with the default seed mode. */
function startFresh() {
  service.close();
  service = new CloakedService({ dbPath: ':memory:', now: () => new Date(clock), random: () => roll, fetchImpl: sites.fetchImpl });
}

/** Makes every site show the current profile. */
const listEverywhere = () => {
  const { fullName, phones, emails, addresses } = service.getProfile();
  sites.respond = () => page(`<h1>${fullName}</h1> ${phones[0] ?? ''} ${emails[0] ?? ''} ${addresses[0] ?? ''}`);
};

const iso = (ms: number) => new Date(ms).toISOString();
const broker = (id: string) => service.getBrokerDetail(id).broker;
const idsWith = (status: BrokerStatus) => service.listBrokers({ status }).map((b) => b.id);
const latestEvent = (id: string) => service.getBrokerDetail(id).events[0]!;
const alias = (id: string) => service.listAliases().find((a) => a.id === id);
const breach = (id: string) => service.listBreaches().find((b) => b.id === id)!;
const rule = (id: string) => service.getCallGuardOverview().rules.find((r) => r.id === id);

function expectConsistentScore() {
  const { privacyScore, scoreBreakdown } = service.getOverview();
  const components: ScoreComponent[] = Object.values(scoreBreakdown);
  expect(components).toHaveLength(4);
  expect(components.reduce((sum, c) => sum + c.weight, 0)).toBe(100);
  for (const { score, weight, points } of components) {
    expect(score).toBeGreaterThanOrEqual(0);
    expect(score).toBeLessThanOrEqual(100);
    expect(points).toBeCloseTo((score * weight) / 100, 2);
  }
  expect(privacyScore).toBe(Math.round(components.reduce((sum, c) => sum + c.points, 0)));
  expect(privacyScore).toBeGreaterThanOrEqual(0);
  expect(privacyScore).toBeLessThanOrEqual(100);
}

describe('demo data', () => {
  it('has 65 brokers spread over the statuses that a past scan leaves behind', () => {
    const { totalBrokers, brokersByStatus, brokersByCategory, actionRequiredCount } = service.getOverview();
    expect(totalBrokers).toBe(65);
    expect(service.listBrokers()).toHaveLength(65);
    expect(brokersByStatus).toEqual({
      unscanned: 0,
      skipped: 0,
      manual_check: 0,
      exposed: 16,
      queued: 0,
      in_progress: 14,
      action_required: 5,
      removed: 18,
      relisted: 3,
      clear: 9,
      defunct: 0,
    });
    expect(actionRequiredCount).toBe(5);
    expect(Object.values(brokersByCategory).reduce((sum, c) => sum + c.total, 0)).toBe(65);
  });

  it('gives brokers the details that fit their status', () => {
    for (const b of service.listBrokers()) {
      expect(b.exposedFields.length > 0, b.name).toBe(b.status !== 'clear');
      expect(b.removedAt !== undefined, b.name).toBe(b.status === 'removed');
      expect(b.actionRequiredReason !== undefined, b.name).toBe(b.status === 'action_required');
      expect((b.actionRequiredSteps ?? []).length > 0, b.name).toBe(b.status === 'action_required');
    }
  });

  it('has a profile, aliases and breaches', () => {
    expect(service.getProfile()).toMatchObject({
      fullName: 'Alex Mercer',
      dob: '1991-06-14',
      isConfigured: true,
      isDemo: true,
    });
    expect(service.getOverview()).toMatchObject({ isProfileConfigured: true, isDemoMode: true });

    const aliases = service.listAliases();
    expect(aliases).toHaveLength(8);
    expect(new Set(aliases.map((a) => a.password)).size).toBe(8);
    expect(service.getOverview().activeAliasesCount).toBe(6);

    const statuses = service.listBreaches().map((b) => b.status);
    expect(statuses).toHaveLength(6);
    expect(new Set(statuses)).toEqual(new Set(['unresolved', 'in_remediation', 'resolved']));
  });

  it('has Call & Text Guard settings, rules and history', () => {
    const { settings, rules, recentEvents, stats } = service.getCallGuardOverview();
    expect(settings).toMatchObject({ callScreeningEnabled: true, textFilterEnabled: true, sensitivity: 'balanced' });
    expect(rules.map((r) => r.type).sort()).toEqual(['allow', 'allow', 'block', 'block']);
    expect(recentEvents).toHaveLength(12);
    expect(stats.blockedTotal + stats.screenedTotal + stats.allowedTotal).toBe(12);
  });

  it('has a privacy score that adds up from its four components', () => {
    expectConsistentScore();
    expect(Object.keys(service.getOverview().scoreBreakdown).sort()).toEqual([
      'aliasHygiene',
      'breachRemediation',
      'brokerRemoval',
      'spamProtection',
    ]);
  });
});

describe('profile', () => {
  it('changes only the fields provided, and ends demo mode', () => {
    const before = service.getProfile();
    expect(before.isDemo).toBe(true);
    const after = service.updateProfile({ fullName: 'Sam Rivera' });
    expect(after).toEqual({ ...before, fullName: 'Sam Rivera', isDemo: false, updatedAt: iso(START) });
    expect(service.getProfile()).toEqual(after);
    expect(service.getOverview().isDemoMode).toBe(false);
  });

  it('rejects invalid and empty updates', () => {
    expect(() => service.updateProfile({})).toThrow(ValidationError);
    expect(() => service.updateProfile({ emails: ['not-an-email'] })).toThrow(ValidationError);
    expect(() => service.updateProfile({ dob: '1991-13-40' })).toThrow(ValidationError);
  });
});

describe('data brokers', () => {
  describe('listBrokers', () => {
    it('filters by one or several statuses', () => {
      expect(idsWith('relisted').sort()).toEqual([
        'brk_advanced-background-checks',
        'brk_rehold',
        'brk_truepeoplesearch',
      ]);
      expect(service.listBrokers({ status: ['exposed', 'relisted'] })).toHaveLength(19);
    });

    it('filters by category and risk level', () => {
      const financial = service.listBrokers({ category: 'financial_credit' });
      expect(financial).toHaveLength(7);
      expect(financial.every((b) => b.category === 'financial_credit')).toBe(true);

      const highRisk = service.listBrokers({ category: 'financial_credit', riskLevel: 'high' });
      expect(highRisk.map((b) => b.name).sort()).toEqual([
        'Equifax Marketing',
        'Experian Data Solutions',
        'LexisNexis',
      ]);
    });

    it('searches name, domain and notes, ignoring case', () => {
      expect(service.listBrokers({ search: 'SPOKEO' }).map((b) => b.id)).toEqual(['brk_spokeo']);
      expect(service.listBrokers({ search: 'dnb.com' }).map((b) => b.name)).toEqual(['Dun & Bradstreet']);
      service.updateBroker('brk_nuwber', { notes: 'Called their Hotline' });
      expect(service.listBrokers({ search: 'hotline' }).map((b) => b.id)).toEqual(['brk_nuwber']);
      expect(service.listBrokers({ search: 'no such broker' })).toEqual([]);
    });

    it('lists brokers that need the user first', () => {
      const statuses = service.listBrokers().map((b) => b.status);
      expect(statuses.slice(0, 5)).toEqual(Array(5).fill('action_required'));
      expect(statuses.at(-1)).toBe('clear');
    });

    it('rejects unknown filters', () => {
      expect(() => service.listBrokers({ status: 'gone' as BrokerStatus })).toThrow(ValidationError);
    });
  });

  describe('getBrokerDetail', () => {
    it('returns the timeline, newest first', () => {
      const { broker: spokeo, events } = service.getBrokerDetail('brk_spokeo');
      expect(spokeo.name).toBe('Spokeo');
      expect(events.map((e) => e.eventType)).toEqual([
        'removal_confirmed',
        'broker_acknowledged',
        'removal_requested',
        'exposure_detected',
      ]);
      const times = events.map((e) => e.createdAt);
      expect(times).toEqual([...times].sort().reverse());
    });

    it('fills in the CCPA/GDPR letter from the profile', () => {
      const { optOutLetter } = service.getBrokerDetail('brk_whitepages');
      const profile = service.getProfile();
      expect(optOutLetter).toContain('Whitepages (whitepages.com)');
      expect(optOutLetter).toContain(`Full name: ${profile.fullName}`);
      expect(optOutLetter).toContain(profile.addresses[0]);
      expect(optOutLetter).toContain(profile.emails[0]);
      expect(optOutLetter).toContain('California Consumer Privacy Act');
      expect(optOutLetter).toContain('General Data Protection Regulation');
      expect(optOutLetter).not.toMatch(/undefined|null|\[object/);
    });

    it('keeps the letter in step with the profile and its state', () => {
      service.updateProfile({ fullName: 'Sam Rivera', addresses: ['9 Elm Street, Austin, TX 78701'] });
      const { optOutLetter } = service.getBrokerDetail('brk_whitepages');
      expect(optOutLetter).toContain('From: Sam Rivera');
      expect(optOutLetter).toContain('Texas Data Privacy and Security Act');
      expect(optOutLetter).not.toContain('Alex Mercer');
      expect(optOutLetter).not.toContain('California');
    });

    it('reports an unknown id', () => {
      expect(() => service.getBrokerDetail('brk_missing')).toThrow(NotFoundError);
    });
  });

  describe('addCustomBroker', () => {
    it('adds an exposed broker, with the domain taken from a URL', () => {
      const added = service.addCustomBroker({
        name: 'Example Finder',
        domain: 'https://www.Example-Finder.com/people/alex?id=1',
        category: 'people_search',
        notes: 'Found by a friend',
      });
      expect(added).toMatchObject({
        domain: 'example-finder.com',
        status: 'exposed',
        riskLevel: 'medium',
        optOutMethod: 'ccpa_email',
        isCustom: true,
        notes: 'Found by a friend',
      });
      expect(added.exposedFields).toContain('Full Name');
      expect(broker(added.id)).toEqual(added);
      expect(latestEvent(added.id).eventType).toBe('custom_added');
      expect(service.getOverview().totalBrokers).toBe(66);
    });

    it('rejects a duplicate or invalid domain', () => {
      const input = { name: 'Copy', category: 'people_search' as const };
      expect(() => service.addCustomBroker({ ...input, domain: 'www.spokeo.com' })).toThrow(ConflictError);
      expect(() => service.addCustomBroker({ ...input, domain: 'not a domain' })).toThrow(ValidationError);
      expect(service.listBrokers()).toHaveLength(65);
    });
  });

  describe('removal requests', () => {
    it('queues an exposed or relisted broker', () => {
      for (const id of ['brk_nuwber', 'brk_rehold']) {
        const requested = service.requestRemoval(id);
        expect(requested).toMatchObject({
          status: 'queued',
          requestSentAt: iso(START),
          estimatedCompletionAt: iso(START + requested.avgRemovalDays * DAY_MS),
        });
        expect(broker(id)).toEqual(requested);
        expect(latestEvent(id).eventType).toBe('removal_requested');
      }
    });

    it.each(['brk_spokeo', 'brk_anywho', 'brk_peoplefinder', 'brk_whitepages'])('refuses %s', (id) => {
      const before = service.getBrokerDetail(id);
      expect(() => service.requestRemoval(id)).toThrow(ConflictError);
      expect(service.getBrokerDetail(id)).toEqual(before);
    });

    it('requests every open basic listing in bulk, and holds back sensitive ones', () => {
      const result = service.bulkRemoveExposed();
      expect(result.submittedCount).toBe(16);
      expect(result.submitted.every((b) => b.removalTier === 'basic')).toBe(true);
      expect(result.skipped).toEqual([]);
      expect(result.skippedSensitive.map((b) => b.name).sort()).toEqual([
        'CyberBackgroundChecks',
        'Equifax Marketing',
        'Instant Checkmate',
      ]);
      expect(idsWith('queued')).toHaveLength(16);
      // Held back means unchanged, not skipped.
      expect(service.listBrokers({ status: ['exposed', 'relisted'] })).toEqual(result.skippedSensitive);
      expect(service.bulkRemoveExposed()).toMatchObject({ submittedCount: 0, skippedSensitive: { length: 3 } });
    });

    it('includes sensitive brokers in bulk when told to', () => {
      const result = service.bulkRemoveExposed({ includeSensitive: true });
      expect(result).toMatchObject({ submittedCount: 19, skipped: [], skippedSensitive: [] });
      expect(result.submitted.filter((b) => b.removalTier === 'sensitive')).toHaveLength(3);
      expect(idsWith('queued')).toHaveLength(19);
      expect(service.listBrokers({ status: ['exposed', 'relisted'] })).toEqual([]);
    });

    it('limits a bulk request by risk and category', () => {
      const filter = { riskLevel: 'high', category: 'background_check' } as const;
      const { submitted, skippedSensitive } = service.bulkRemoveExposed(filter);
      expect(submitted.map((b) => b.name)).toEqual(['Advanced Background Checks']);
      expect(skippedSensitive.map((b) => b.name).sort()).toEqual(['CyberBackgroundChecks', 'Instant Checkmate']);
      expect(idsWith('queued')).toHaveLength(1);

      expect(service.bulkRemoveExposed({ ...filter, includeSensitive: true }).submittedCount).toBe(2);
      expect(idsWith('queued')).toHaveLength(3);
    });

    it('holds back a sensitive broker even when it is named', () => {
      const brokerIds = ['brk_nuwber', 'brk_instant-checkmate'];
      const result = service.bulkRemoveExposed({ brokerIds });
      expect(result.submitted.map((b) => b.id)).toEqual(['brk_nuwber']);
      expect(result.skippedSensitive.map((b) => b.id)).toEqual(['brk_instant-checkmate']);
      expect(broker('brk_instant-checkmate').status).toBe('exposed');
    });

    it('explains which ids it skipped', () => {
      const result = service.bulkRemoveExposed({
        brokerIds: ['brk_nuwber', 'brk_nuwber', 'brk_spokeo', 'brk_missing'],
      });
      expect(result.submitted.map((b) => b.id)).toEqual(['brk_nuwber']);
      expect(result.skipped).toEqual([
        { brokerId: 'brk_spokeo', reason: 'the listing is already removed' },
        { brokerId: 'brk_missing', reason: 'broker not found' },
      ]);
    });
  });

  describe('completeVerification', () => {
    it('moves the broker forward and records the details', () => {
      const verified = service.completeVerification('brk_whitepages', { confirmationCode: '4821', note: 'By phone' });
      expect(verified.status).toBe('in_progress');
      expect(verified.actionRequiredReason).toBeUndefined();
      expect(verified.actionRequiredSteps).toBeUndefined();
      expect(verified.estimatedCompletionAt).toBe(iso(START + 7 * DAY_MS));
      expect(broker('brk_whitepages')).toEqual(verified);

      const event = latestEvent('brk_whitepages');
      expect(event.eventType).toBe('verification_completed');
      expect(event.description).toContain('4821');
      expect(event.description).toContain('By phone');
    });

    it('raises the privacy score', () => {
      const before = service.getOverview();
      for (const id of idsWith('action_required')) service.completeVerification(id);
      const after = service.getOverview();
      expect(after.actionRequiredCount).toBe(0);
      expect(after.scoreBreakdown.brokerRemoval.score).toBeGreaterThan(before.scoreBreakdown.brokerRemoval.score);
      expect(after.privacyScore).toBeGreaterThan(before.privacyScore);
      expectConsistentScore();
    });

    it('refuses a broker that needs no verification', () => {
      expect(() => service.completeVerification('brk_spokeo')).toThrow(ConflictError);
      service.completeVerification('brk_whitepages');
      expect(() => service.completeVerification('brk_whitepages')).toThrow(ConflictError);
    });
  });

  describe('rescanBroker', () => {
    it('leaves the status alone when a removed listing is still gone', async () => {
      clock += DAY_MS;
      const result = await service.rescanBroker('brk_spokeo');
      expect(result).toMatchObject({ previousStatus: 'removed', statusChanged: false });
      expect(result.broker).toMatchObject({ lastScannedAt: iso(clock), lastCheckOutcome: 'clear' });
      expect(latestEvent('brk_spokeo').eventType).toBe('rescan_completed');
      expect(sites.requests).toEqual(['https://www.spokeo.com/Alex-Mercer']);
    });

    it('finds a relisting only when the page shows one', async () => {
      listEverywhere();
      const result = await service.rescanBroker('brk_spokeo');
      expect(result).toMatchObject({ previousStatus: 'removed', statusChanged: true });
      expect(result.broker).toMatchObject({ status: 'relisted', reappearanceCount: 1, lastCheckOutcome: 'exposed' });
      expect(result.broker.removedAt).toBeUndefined();
      expect(result.broker.exposedFields).toEqual(['Full Name', 'Phone Number', 'Email Address', 'Current Address', 'City & State']);
    });

    it('does not take a blocked page for a removal or a relisting', async () => {
      sites.respond = () => page('Just a moment...', { status: 403 });
      const { broker: spokeo, statusChanged } = await service.rescanBroker('brk_spokeo');
      expect(statusChanged).toBe(false);
      expect(spokeo).toMatchObject({ status: 'removed', lastCheckOutcome: 'blocked_bot_check' });
      expect(spokeo.lastCheckNote).toContain('Cloudflare');
    });

    it('confirms a removal in progress once the live search shows no match', async () => {
      service.requestRemoval('brk_nuwber');
      service.updateBroker('brk_nuwber', { status: 'in_progress' });
      listEverywhere();
      expect((await service.rescanBroker('brk_nuwber')).broker.status).toBe('in_progress');
      sites.respond = () => page('Nothing here');
      expect((await service.rescanBroker('brk_nuwber')).broker).toMatchObject({ status: 'removed', removedAt: iso(clock) });
    });

    it('drops the result when the profile changes during the check', async () => {
      const before = service.getBrokerDetail('brk_spokeo');
      sites.respond = () => {
        service.updateProfile({ fullName: 'Sam Rivera' });
        return page('Alex Mercer');
      };
      await expect(service.rescanBroker('brk_spokeo')).rejects.toThrow(/profile changed/);
      expect(service.getBrokerDetail('brk_spokeo').events).toEqual(before.events);
      expect(broker('brk_spokeo').status).toBe('removed');
    });
  });

  describe('recordManualCheck', () => {
    it.each([
      ['exposed', 'exposure_detected'],
      ['clear', 'rescan_completed'],
      ['in_progress', 'removal_requested'],
      ['removed', 'removal_confirmed'],
      ['skipped', 'skipped_sharing'],
      ['defunct', 'status_changed'],
    ] as const)('records the verdict %s', async (verdict, eventType) => {
      startFresh();
      service.updateProfile({ fullName: 'Sam Rivera' });
      await service.runExposureScan();
      const before = broker('brk_radaris');
      expect(before).toMatchObject({ status: 'manual_check', exposedFields: [] });
      clock += DAY_MS;
      const checked = service.recordManualCheck('brk_radaris', { verdict, note: 'Page 2 of the results' });
      expect(checked).toMatchObject({
        status: verdict,
        lastCheckOutcome: 'user_verified',
        lastCheckNote: 'Page 2 of the results',
        lastScannedAt: iso(clock),
        // Nothing the user did not report.
        exposedFields: [],
      });
      expect(broker('brk_radaris')).toEqual(checked);
      expect(latestEvent('brk_radaris')).toMatchObject({ eventType, createdAt: iso(clock) });
      expect(latestEvent('brk_radaris').description).toContain('Page 2 of the results');
    });

    it('keeps the fields the user saw, and stands against later scans that show nothing', async () => {
      service.recordManualCheck('brk_idcrawl', { verdict: 'exposed', matchedFields: ['Full Name', 'Photo'] });
      expect(broker('brk_idcrawl').exposedDataPreview).toEqual({ 'Full Name': 'Alex Mercer', Photo: 'Listed' });
      await service.runExposureScan();
      expect(broker('brk_idcrawl')).toMatchObject({ status: 'exposed', lastCheckOutcome: 'user_verified' });
    });

    it('counts a removed listing that is back as a relisting', () => {
      expect(service.recordManualCheck('brk_spokeo', { verdict: 'exposed' })).toMatchObject({
        status: 'relisted',
        reappearanceCount: 1,
      });
    });

    describe('with the exact details the user ticked', () => {
      const PROFILE = {
        fullName: 'Sam Rivera',
        emails: ['new@example.com', 'old@example.com', 'work@example.com'],
        phones: ['+1 512 555 0101', '+1 512 555 0102'],
        addresses: ['9 Elm St, Austin, TX 78701', '305 Birchwood Ln, Austin, TX 78702', '7 Oak Ave, Dallas, TX 75201'],
      };
      const PREVIEW = {
        'Email Address': 'old@example.com · work@example.com',
        'Past Addresses': '305 Birchwood Ln, Austin, TX 78702',
        'Phone Number': '+1 512 555 0102',
      };
      const FIELDS = Object.keys(PREVIEW);
      beforeEach(() => {
        startFresh();
        service.updateProfile(PROFILE);
      });

      it('stores them as they are, rather than the first of each in the profile', () => {
        const checked = service.recordManualCheck('brk_radaris', { verdict: 'exposed', matchedFields: FIELDS, matchedPreview: PREVIEW });
        expect(checked).toMatchObject({ status: 'exposed', exposedFields: FIELDS });
        expect(checked.exposedDataPreview).toEqual(PREVIEW);
        expect(broker('brk_radaris')).toEqual(checked);
        // Nor does a later change of the profile replace them.
        service.updateProfile({ emails: ['first@example.com', ...PROFILE.emails] });
        expect(broker('brk_radaris').exposedDataPreview).toEqual(PREVIEW);
      });

      it('takes the fields from the preview when they are not given', () => {
        expect(service.recordManualCheck('brk_radaris', { verdict: 'exposed', matchedPreview: PREVIEW }).exposedFields).toEqual(FIELDS);
      });

      it('updates a listing that is exposed already, without counting it as a new exposure', () => {
        service.recordManualCheck('brk_radaris', { verdict: 'exposed', matchedPreview: PREVIEW, note: 'Page 2' });
        const cursor = service.alertCursor();
        const matchedPreview = { 'Email Address': 'work@example.com' };
        const updated = service.recordManualCheck('brk_radaris', { verdict: 'exposed', matchedFields: ['Email Address'], matchedPreview });
        expect(updated).toMatchObject({ status: 'exposed', exposedFields: ['Email Address'], lastCheckNote: 'Page 2' });
        expect(broker('brk_radaris').exposedDataPreview).toEqual(matchedPreview);
        expect(latestEvent('brk_radaris').title).toBe('Exposed details updated');
        expect(service.alertsSince(cursor).exposures).toEqual([]);

        const emptied = service.recordManualCheck('brk_radaris', { verdict: 'exposed', matchedFields: [], matchedPreview: {} });
        expect(emptied).toMatchObject({ status: 'exposed', exposedFields: [], exposedDataPreview: {} });
      });

      it('leaves a pending removal request as it is with keepStatus', () => {
        service.recordManualCheck('brk_radaris', { verdict: 'exposed' });
        const pending = service.recordManualCheck('brk_radaris', { verdict: 'in_progress' });
        clock += DAY_MS;
        const input = { verdict: 'exposed', matchedPreview: PREVIEW } as const;
        const { requestSentAt, estimatedCompletionAt } = pending;
        expect(service.recordManualCheck('brk_radaris', { ...input, keepStatus: true })).toMatchObject({
          status: 'in_progress',
          requestSentAt,
          estimatedCompletionAt,
          exposedDataPreview: PREVIEW,
        });
        // Marking it exposed again does end the request.
        expect(service.recordManualCheck('brk_radaris', input).status).toBe('exposed');
        service.recordManualCheck('brk_radaris', { verdict: 'clear' });
        expect(() => service.recordManualCheck('brk_radaris', { ...input, keepStatus: true })).toThrow(ConflictError);
        expect(broker('brk_radaris')).toMatchObject({ status: 'clear', exposedFields: [] });
      });

      it.each(['basic', 'sensitive'] as const)('names them in the letter to a %s broker', (removalTier) => {
        const { id } = service.listBrokers({ removalTier })[0]!;
        service.recordManualCheck(id, { verdict: 'exposed', matchedPreview: PREVIEW });
        const { optOutLetter } = service.getBrokerDetail(id);
        for (const value of Object.values(PREVIEW).flatMap((preview) => preview.split(' · '))) expect(optOutLetter).toContain(value);
        // The first address is the one to reply to.
        expect(optOutLetter).toContain('new@example.com');
        expect(optOutLetter).not.toContain('7 Oak Ave');
        expect(optOutLetter).not.toContain('+1 512 555 0101');
      });

      it('rejects a preview that is not made of short texts', () => {
        const record = (matchedPreview: unknown) => () =>
          service.recordManualCheck('brk_radaris', { verdict: 'exposed', matchedPreview: matchedPreview as Record<string, string> });
        expect(record({ 'Email Address': 5 })).toThrow(ValidationError);
        expect(record({ 'Email Address': 'x'.repeat(16_001) })).toThrow(ValidationError);
        expect(record(Object.fromEntries(Array.from({ length: 31 }, (_, i) => [`Field ${i}`, 'x'])))).toThrow(ValidationError);
      });
    });

    it('rejects an unknown verdict', () => {
      expect(() => service.recordManualCheck('brk_spokeo', { verdict: 'maybe' as 'clear' })).toThrow(ValidationError);
    });
  });

  describe('updateBroker', () => {
    it('sets, replaces and clears a note', () => {
      expect(service.updateBroker('brk_nuwber', { notes: 'First' }).notes).toBe('First');
      expect(service.updateBroker('brk_nuwber', { notes: 'Second' }).notes).toBe('Second');
      expect(service.updateBroker('brk_nuwber', { notes: '' }).notes).toBeUndefined();
      expect(broker('brk_nuwber').notes).toBeUndefined();
      expect(latestEvent('brk_nuwber').title).toBe('Note cleared');
    });

    it.each(BROKER_STATUSES)('keeps dependent fields consistent when set to %s', (status) => {
      // From a status that differs from the target.
      const id = status === 'exposed' ? 'brk_spokeo' : 'brk_nuwber';
      const updated = service.updateBroker(id, { status });
      expect(updated.status).toBe(status);
      expect(updated.removedAt).toBe(status === 'removed' ? iso(START) : undefined);
      expect(updated.actionRequiredSteps !== undefined).toBe(status === 'action_required');
      expect(updated.exposedFields.length > 0).toBe(!['clear', 'unscanned', 'manual_check', 'defunct'].includes(status));
      expect(updated.lastScannedAt === '').toBe(status === 'unscanned');
      expect(broker(id)).toEqual(updated);
      expect(latestEvent(id).eventType).toBe('status_changed');
    });

    it('changes the note without touching the status, and the reverse', () => {
      service.updateBroker('brk_nuwber', { notes: 'Keep me' });
      expect(broker('brk_nuwber').status).toBe('exposed');
      service.updateBroker('brk_nuwber', { status: 'removed' });
      expect(broker('brk_nuwber').notes).toBe('Keep me');
    });

    it('rejects an empty update', () => {
      expect(() => service.updateBroker('brk_nuwber', {})).toThrow(ValidationError);
    });
  });

  describe('simulateBrokerResponses', () => {
    it('acknowledges queued requests and confirms those in progress', () => {
      service.requestRemoval('brk_nuwber');
      const result = service.simulateBrokerResponses({ count: 100 });
      expect(result.processedCount).toBe(15);
      expect(result.acknowledged.map((b) => b.id)).toEqual(['brk_nuwber']);
      expect(result.removed).toHaveLength(14);
      expect(result.actionRequired).toEqual([]);
      expect(idsWith('in_progress')).toEqual(['brk_nuwber']);
      expect(idsWith('removed')).toHaveLength(18 + 14);
    });

    it('can ask the user for a verification', () => {
      roll = ALWAYS;
      const { actionRequired } = service.simulateBrokerResponses({ count: 1 });
      expect(actionRequired).toHaveLength(1);
      const [asked] = actionRequired;
      expect(broker(asked!.id)).toMatchObject({ status: 'action_required' });
      expect(broker(asked!.id).actionRequiredSteps!.length).toBeGreaterThan(0);
    });

    it('handles at most `count`, oldest request first', () => {
      const oldest = service
        .listBrokers({ status: 'in_progress' })
        .sort((a, b) => a.requestSentAt!.localeCompare(b.requestSentAt!))
        .slice(0, 5)
        .map((b) => b.id);
      expect(service.simulateBrokerResponses().removed.map((b) => b.id)).toEqual(oldest);
    });

    it('does nothing when no request is pending', () => {
      service.simulateBrokerResponses({ count: 100 });
      expect(service.simulateBrokerResponses()).toMatchObject({
        processedCount: 0,
        summary: 'No removal requests are pending',
      });
    });
  });
});

describe('scans & monitoring', () => {
  it('checks only brokers without a request or removal, and invents nothing', async () => {
    clock += DAY_MS;
    const result = await service.runExposureScan();
    // 16 exposed, 3 relisted and 9 clear.
    expect(result).toMatchObject({
      brokersScanned: 28,
      newExposures: [],
      verifiedClearCount: 4,
      blockedByBotCheckCount: 0,
      noPublicSearchCount: 24,
      unreachableCount: 0,
      openExposureCount: 16,
      autoSubmittedCount: 0,
      nextScheduledScanAt: iso(clock + 7 * DAY_MS),
    });
    expect(sites.requests).toHaveLength(4);
    expect(broker('brk_nuwber')).toMatchObject({ status: 'clear', lastCheckOutcome: 'clear', exposedFields: [] });
    expect(broker('brk_spokeo').lastScannedAt).not.toBe(iso(clock));
    expect(service.getMonitoringSettings().lastFullScanAt).toBe(iso(clock));
  });

  it('gives the same answer twice, whatever the dice say', async () => {
    startFresh();
    service.updateProfile({ fullName: 'Sam Rivera' });
    roll = ALWAYS;
    sites.respond = (url) => page(url.includes('spokeo') ? 'Sam Rivera, age 40' : 'Nobody');
    const first = await service.runExposureScan();
    expect(first.newExposures.map((b) => b.id)).toEqual(['brk_spokeo']);
    expect(first.newExposures[0]).toMatchObject({
      status: 'exposed',
      exposedFields: ['Full Name'],
      exposedDataPreview: { 'Full Name': 'Sam Rivera' },
      checkedUrl: 'https://www.spokeo.com/Sam-Rivera',
    });
    const statuses = () => service.listBrokers().map((b) => [b.id, b.status]);
    const before = statuses();
    expect(await service.runExposureScan()).toMatchObject({ newExposures: [], openExposureCount: 1 });
    expect(statuses()).toEqual(before);
  });

  it.each([
    ['blocked_bot_check', () => page('<div class="cf-turnstile"></div>'), 'blockedByBotCheckCount'],
    ['unreachable', () => page('Oops', { status: 500 }), 'unreachableCount'],
    ['unreachable', () => Promise.reject(new TypeError('fetch failed')), 'unreachableCount'],
  ] as const)('leaves a %s site to the user and says why', async (outcome, respond, counter) => {
    startFresh();
    service.updateProfile({ fullName: 'Sam Rivera' });
    sites.respond = respond;
    const result = await service.runExposureScan();
    expect(result).toMatchObject({ brokersScanned: 65, newExposures: [], verifiedClearCount: 0 });
    expect(result[counter]).toBe(sites.requests.length);
    expect(result[counter] + result.noPublicSearchCount).toBe(65);
    expect(idsWith('manual_check')).toHaveLength(65);
    expect(broker('brk_spokeo')).toMatchObject({ lastCheckOutcome: outcome, lastCheckNote: expect.stringMatching(/\S/) });
    expect(latestEvent('brk_spokeo').eventType).toBe('manual_check_required');
    // Unknown is neither good nor bad.
    const { score, explanation } = service.getOverview().scoreBreakdown.brokerRemoval;
    expect(score).toBe(50);
    expect(explanation).toContain('65 awaiting manual check');
  });

  it('reports progress for every broker', async () => {
    const events: ScanProgressEvent[] = [];
    await service.runExposureScan({ onProgress: (event) => events.push(event) });
    expect(events.map((e) => e.completed)).toEqual(Array.from({ length: 28 }, (_, i) => i + 1));
    expect(events.every((e) => e.total === 28 && e.brokerName !== '')).toBe(true);
  });

  it('joins a scan that is already running', async () => {
    const [first, second] = await Promise.all([service.runExposureScan(), service.runExposureScan()]);
    expect(second).toBe(first);
    expect(sites.requests).toHaveLength(4);
  });

  it('leaves alone a broker that changed during the scan', async () => {
    sites.respond = () => {
      if (broker('brk_nuwber').status === 'exposed') service.requestRemoval('brk_nuwber');
      return page('Nobody');
    };
    await service.runExposureScan();
    expect(broker('brk_nuwber').status).toBe('queued');
  });

  it('re-checks removed listings only, and says which it could not check', async () => {
    clock += DAY_MS;
    const result = await service.runRescanCheck();
    expect(result).toMatchObject({
      brokersChecked: 18,
      stillRemovedCount: 5,
      unverifiedCount: 13,
      relisted: [],
      autoSubmittedCount: 0,
    });
    expect(idsWith('removed')).toHaveLength(18);
    expect(broker('brk_spokeo').lastScannedAt).toBe(iso(clock));
    expect(broker('brk_nuwber').lastScannedAt).not.toBe(iso(clock));
  });

  it('leaves relistings for the user while auto-submit is off', async () => {
    listEverywhere();
    const result = await service.runRescanCheck();
    expect(result).toMatchObject({ stillRemovedCount: 0, autoSubmittedCount: 0 });
    expect(result.relisted).toHaveLength(5);
    expect(idsWith('relisted')).toHaveLength(3 + 5);
    expect(idsWith('queued')).toEqual([]);
  });

  it('requests removal of basic relistings while auto-submit is on', async () => {
    service.updateMonitoringSettings({ autoSubmitRemovals: true });
    const alreadyRelisted = idsWith('relisted');
    listEverywhere();
    const { relisted, autoSubmittedCount } = await service.runRescanCheck();
    expect(relisted).toHaveLength(5);
    expect(autoSubmittedCount).toBe(5);
    expect(service.listBrokers({ status: 'queued' }).every((b) => b.removalTier === 'basic')).toBe(true);
    // Listings that were already relisted before the check still wait for the user.
    expect(idsWith('relisted')).toEqual(alreadyRelisted);
    expect(broker('brk_spokeo').reappearanceCount).toBe(1);
    expect(service.getBrokerDetail('brk_spokeo').events.slice(0, 2).map((e) => e.eventType)).toEqual([
      'removal_requested',
      'relisted',
    ]);
  });

  it('reschedules when the frequency changes', () => {
    const scheduled = service.getMonitoringSettings().nextScheduledScanAt;
    expect(service.updateMonitoringSettings({ relistAlerts: false }).nextScheduledScanAt).toBe(scheduled);
    expect(service.updateMonitoringSettings({ frequency: 'monthly' }).nextScheduledScanAt).toBe(
      iso(START + 30 * DAY_MS),
    );
    expect(service.updateMonitoringSettings({ frequency: 'biweekly' }).nextScheduledScanAt).toBe(
      iso(START + 14 * DAY_MS),
    );
  });

  it('stops and resumes automatic rescans', async () => {
    expect(service.updateMonitoringSettings({ autoRescanEnabled: false }).nextScheduledScanAt).toBeNull();
    clock += 365 * DAY_MS;
    expect(service.isRescanDue()).toBe(false);
    expect((await service.runExposureScan()).nextScheduledScanAt).toBeNull();

    const resumed = service.updateMonitoringSettings({ autoRescanEnabled: true });
    expect(resumed.nextScheduledScanAt).toBe(iso(clock + 7 * DAY_MS));
    expect(service.isRescanDue()).toBe(false);
    clock += 7 * DAY_MS;
    expect(service.isRescanDue()).toBe(true);
  });

  it('reports alerts recorded after a cursor', async () => {
    const cursor = service.alertCursor();
    listEverywhere();
    await service.runExposureScan();
    await service.runRescanCheck();
    service.simulateSpamEvent({ kind: 'call', category: 'scam' });
    const alerts = service.alertsSince(cursor);
    // 411.com was clear; the others with a search were exposed already.
    expect(alerts.exposures.map((e) => e.brokerId)).toEqual(['brk_411com']);
    expect(alerts.relistings).toHaveLength(5);
    expect(alerts.blockedSpam).toHaveLength(1);
    expect(service.alertsSince(alerts.cursor)).toMatchObject({ exposures: [], relistings: [], blockedSpam: [] });
  });
});

describe('aliases', () => {
  it('generates strong credentials without saving them', () => {
    const credentials = service.generateAliasCredentials('Book Club');
    expect(credentials.email).toMatch(/^book-club\.[a-z0-9]{5}@cloaked\.id$/);
    expect(credentials.phone).toMatch(/^\+1 \(\d{3}\) 555-01\d{2}$/);
    expect(credentials.username).toMatch(/^[a-z]+_[a-z]+_\d{4}$/);
    expect(credentials.password).toHaveLength(20);
    for (const kind of [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z0-9]/]) expect(credentials.password).toMatch(kind);
    expect(service.generateAliasCredentials('Book Club').password).not.toBe(credentials.password);
    expect(service.listAliases()).toHaveLength(8);
  });

  it('creates an alias with generated credentials', () => {
    const created = service.createAlias({ label: 'Netflix', website: 'https://netflix.com/browse', forwardSms: false });
    expect(created).toMatchObject({
      label: 'Netflix',
      website: 'netflix.com',
      category: 'other',
      status: 'active',
      forwardEmail: true,
      forwardSms: false,
      createdAt: iso(START),
    });
    expect(created.email).toMatch(/^netflix\./);
    expect(alias(created.id)).toEqual(created);
    expect(service.getOverview().activeAliasesCount).toBe(7);
  });

  it('keeps provided credentials and refuses a duplicate email', () => {
    const input = { label: 'Mine', email: 'mine@cloaked.id', password: 'correct horse' };
    expect(service.createAlias(input)).toMatchObject(input);
    expect(() => service.createAlias({ ...input, email: 'MINE@cloaked.id' })).toThrow(ConflictError);
  });

  it('filters by status, category and text', () => {
    expect(service.listAliases({ status: 'muted' }).map((a) => a.label)).toEqual(['Fashion Newsletter']);
    expect(service.listAliases({ category: 'shopping' })).toHaveLength(2);
    expect(service.listAliases({ search: 'chase' }).map((a) => a.id)).toEqual(['als_chase-bank']);
  });

  it('changes the status and leaves everything else alone', () => {
    const before = alias('als_amazon')!;
    expect(service.updateAlias('als_amazon', { status: 'burned' })).toEqual({ ...before, status: 'burned' });
    expect(alias('als_amazon')).toEqual({ ...before, status: 'burned' });
    expect(service.getOverview().activeAliasesCount).toBe(5);
  });

  it('regenerates the password', () => {
    const before = alias('als_amazon')!;
    const after = service.updateAlias('als_amazon', { regeneratePassword: true });
    expect(after.password).not.toBe(before.password);
    expect(after).toEqual({ ...before, password: after.password });
    expect(() => service.updateAlias('als_amazon', { regeneratePassword: true, password: 'something-else' })).toThrow(
      ValidationError,
    );
  });

  it('clears the website and notes with an empty string', () => {
    expect(alias('als_chase-bank')).toMatchObject({ website: 'chase.com', notes: expect.any(String) });
    service.updateAlias('als_chase-bank', { website: '', notes: '' });
    const cleared = alias('als_chase-bank')!;
    expect(cleared.website).toBeUndefined();
    expect(cleared.notes).toBeUndefined();
  });

  it('deletes an alias once', () => {
    expect(service.deleteAlias('als_amazon')).toEqual({ deletedId: 'als_amazon' });
    expect(alias('als_amazon')).toBeUndefined();
    expect(service.listAliases()).toHaveLength(7);
    expect(() => service.deleteAlias('als_amazon')).toThrow(NotFoundError);
  });
});

describe('dark web breaches', () => {
  it('moves from unresolved to resolved with its checklist, and raises the score', () => {
    const { status, checklist } = breach('brc_att');
    expect(status).toBe('unresolved');
    const before = service.getOverview();

    checklist.forEach((item, i) => {
      const updated = service.updateBreach('brc_att', { checklistItemId: item.id });
      expect(updated.status).toBe(i === checklist.length - 1 ? 'resolved' : 'in_remediation');
      expect(breach('brc_att')).toEqual(updated);
    });

    const after = service.getOverview();
    expect(after.unresolvedBreachesCount).toBe(before.unresolvedBreachesCount - 1);
    expect(after.scoreBreakdown.breachRemediation.score).toBeGreaterThan(before.scoreBreakdown.breachRemediation.score);
    expect(after.privacyScore).toBeGreaterThan(before.privacyScore);
    expectConsistentScore();
  });

  it('goes back when items are unticked', () => {
    service.updateBreach('brc_att', { status: 'resolved' });
    const { checklist } = breach('brc_att');
    expect(checklist.every((item) => item.completed)).toBe(true);
    const statuses = checklist.map(
      (item) => service.updateBreach('brc_att', { checklistItemId: item.id, completed: false }).status,
    );
    expect(statuses).toEqual([...Array(checklist.length - 1).fill('in_remediation'), 'unresolved']);
  });

  it('resets the checklist when set to unresolved', () => {
    const updated = service.updateBreach('brc_national-public-data', { status: 'unresolved' });
    expect(updated.checklist.some((item) => item.completed)).toBe(false);
  });

  it('rejects ambiguous updates and unknown items', () => {
    expect(() => service.updateBreach('brc_att', {})).toThrow(ValidationError);
    expect(() => service.updateBreach('brc_att', { checklistItemId: 'step-1', status: 'resolved' })).toThrow(
      ValidationError,
    );
    expect(() => service.updateBreach('brc_att', { checklistItemId: 'step-99' })).toThrow(NotFoundError);
  });

  it('filters by severity and status', () => {
    expect(service.listBreaches({ severity: 'critical' })).toHaveLength(2);
    expect(service.listBreaches({ severity: 'critical', status: 'unresolved' }).map((b) => b.id)).toEqual(['brc_att']);
  });

  it('scans the profile’s emails and phones', () => {
    const { emails, phones } = service.getProfile();
    const result = service.runDarkWebScan();
    expect(result.identifiersScanned).toEqual([...emails, ...phones]);
    expect(result.newBreaches).toEqual([]);
    expect(service.listBreaches()).toHaveLength(6);
  });

  it('finds each new breach once', () => {
    roll = ALWAYS;
    const first = service.runDarkWebScan();
    expect(first.newBreaches).toHaveLength(1);
    expect(first.newBreaches[0]).toMatchObject({
      status: 'unresolved',
      exposedIdentifier: service.getProfile().emails[0],
      discoveredAt: iso(START),
    });
    for (let i = 0; i < 10; i++) service.runDarkWebScan();
    const ids = service.listBreaches().map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toHaveLength(11);
    expect(service.runDarkWebScan().newBreaches).toEqual([]);
  });
});

describe('Call & Text Guard', () => {
  /** A caller that no seeded rule matches. */
  const NUMBER = '+1 (900) 555-0101';

  it('updates settings and the score', () => {
    const before = service.getOverview();
    const settings = service.updateCallGuardSettings({ callScreeningEnabled: false, screeningGreeting: 'Who is it?' });
    expect(settings).toMatchObject({
      callScreeningEnabled: false,
      textFilterEnabled: true,
      screeningGreeting: 'Who is it?',
    });
    expect(service.getCallGuardOverview().settings).toEqual(settings);
    expect(service.getOverview().scoreBreakdown.spamProtection.score).toBeLessThan(
      before.scoreBreakdown.spamProtection.score,
    );
    expectConsistentScore();
  });

  it('blocks numbers that match a wildcard rule and counts the hits', () => {
    const { id } = service.addNumberRule({ pattern: '+1 900 555 *', type: 'block', label: 'Premium numbers' });
    expect(rule(id)).toMatchObject({ hitCount: 0, createdAt: iso(START) });

    const event = service.simulateSpamEvent({ kind: 'call', category: 'legitimate', fromNumber: NUMBER });
    expect(event.action).toBe('blocked');
    expect(event.reason).toContain('Premium numbers');
    service.simulateSpamEvent({ kind: 'sms', category: 'legitimate', fromNumber: '9005550102' });
    expect(rule(id)!.hitCount).toBe(2);

    // A different exchange does not match.
    expect(service.simulateSpamEvent({ kind: 'sms', category: 'legitimate', fromNumber: '9005560102' }).action).toBe(
      'allowed',
    );
    expect(rule(id)!.hitCount).toBe(2);
  });

  it('lets an allow rule win over a block rule and over the risk score', () => {
    const block = service.addNumberRule({ pattern: '900555*', type: 'block' });
    const allow = service.addNumberRule({ pattern: '+1 900 555 01*', type: 'allow', label: 'Clinic' });
    const event = service.simulateSpamEvent({ kind: 'call', category: 'scam', fromNumber: NUMBER });
    expect(event.action).toBe('allowed');
    expect(event.reason).toContain('Clinic');
    expect(rule(allow.id)!.hitCount).toBe(1);
    expect(rule(block.id)!.hitCount).toBe(0);
  });

  it('stops applying a rule once it is removed', () => {
    const { id } = service.addNumberRule({ pattern: '900 555 *', type: 'allow' });
    const call = { kind: 'call', category: 'scam', fromNumber: NUMBER } as const;
    expect(service.simulateSpamEvent(call).action).toBe('allowed');
    expect(service.removeNumberRule(id)).toEqual({ deletedId: id });
    expect(rule(id)).toBeUndefined();
    expect(service.simulateSpamEvent(call).action).toBe('blocked');
    expect(() => service.removeNumberRule(id)).toThrow(NotFoundError);
  });

  it('rejects duplicate and overly broad patterns', () => {
    service.addNumberRule({ pattern: '+1 (900) 555-0101', type: 'block' });
    expect(() => service.addNumberRule({ pattern: '900.555.0101', type: 'allow' })).toThrow(ConflictError);
    expect(() => service.addNumberRule({ pattern: '*', type: 'block' })).toThrow(ValidationError);
    expect(() => service.addNumberRule({ pattern: 'call me', type: 'block' })).toThrow(ValidationError);
  });

  it('follows the settings when no rule matches', () => {
    const call = () => service.simulateSpamEvent({ kind: 'call', category: 'political', fromNumber: NUMBER }).action;
    const link = () =>
      service.simulateSpamEvent({
        kind: 'sms',
        category: 'political',
        fromNumber: NUMBER,
        content: 'Vote: https://vote.example',
      }).action;

    expect(call()).toBe('screened');
    expect(link()).toBe('blocked');
    service.updateCallGuardSettings({ screenUnknownCallers: false, blockPhishingLinks: false });
    expect(call()).toBe('allowed');
    expect(link()).toBe('allowed');
    service.updateCallGuardSettings({ sensitivity: 'strict' });
    expect(call()).toBe('blocked');
    expect(link()).toBe('blocked');
    service.updateCallGuardSettings({ callScreeningEnabled: false, textFilterEnabled: false });
    expect(call()).toBe('allowed');
    expect(link()).toBe('allowed');
  });

  it('records each event and counts it', () => {
    const before = service.getCallGuardOverview().stats;
    const event = service.simulateSpamEvent({ kind: 'sms', category: 'scam', content: 'You won!' });
    const { recentEvents, stats } = service.getCallGuardOverview();
    expect(recentEvents[0]).toEqual(event);
    expect(event).toMatchObject({ kind: 'sms', category: 'scam', content: 'You won!', action: 'blocked' });
    expect(stats.blockedTotal).toBe(before.blockedTotal + 1);
    expect(service.getOverview().blockedSpamCount).toBe(stats.blockedTotal);
  });
});

describe('compliance reports', () => {
  const CANARY = 'Canary-Passw0rd-7731';

  /** As `escapeHtml` in core/report.ts writes them. */
  const escaped = (value: string) => value.replaceAll('&', '&amp;');

  it('exports everything as JSON, without passwords', () => {
    service.createAlias({ label: 'Canary', password: CANARY });
    const report = service.exportReport('json');
    expect(report).toMatchObject({
      format: 'json',
      filename: 'cloaked-privacy-report-2026-03-10.json',
      mimeType: 'application/json',
    });
    const content = JSON.parse(report.content) as PrivacyReport;
    expect(content.disclosure).toBe(REPORT_DISCLOSURE);
    expect(content.disclosure).toMatch(/simulated/);
    expect(content.profile).toEqual(service.getProfile());
    expect(content.brokers).toHaveLength(65);
    expect(content.breaches).toHaveLength(6);
    expect(content.aliases).toHaveLength(9);
    for (const entry of content.aliases) expect(entry).not.toHaveProperty('password');
    for (const { password } of service.listAliases()) expect(report.content).not.toContain(password);
  });

  it('exports printable HTML, without passwords', () => {
    service.createAlias({ label: 'Canary', password: CANARY });
    const { content, mimeType } = service.exportReport('html');
    expect(mimeType).toBe('text/html');
    expect(content).toMatch(/^<!doctype html>/);
    expect(content).toContain(REPORT_DISCLOSURE);
    expect(content).toContain('Alex Mercer');
    expect(content).toContain('Canary');
    for (const { password } of service.listAliases()) {
      expect(content).not.toContain(password);
      expect(content).not.toContain(escaped(password));
    }
  });

  it('escapes user text in HTML', () => {
    service.updateProfile({ fullName: '<script>alert("x")</script>' });
    const { content } = service.exportReport('html');
    expect(content).not.toContain('<script>');
    expect(content).toContain('&lt;script&gt;');
  });

  it('rejects an unknown format', () => {
    expect(() => service.exportReport('pdf' as 'json')).toThrow(ValidationError);
  });
});

describe('first run', () => {
  const NAME = 'Sam Rivera';

  beforeEach(startFresh);

  it('starts with an empty profile and 65 unscanned brokers', () => {
    expect(service.getProfile()).toMatchObject({
      isConfigured: false,
      isDemo: false,
      fullName: '',
      dob: '',
      formerNames: [],
      addresses: [],
      phones: [],
      emails: [],
      relatives: [],
      employers: [],
    });

    const brokers = service.listBrokers();
    expect(brokers).toHaveLength(65);
    expect(idsWith('unscanned')).toHaveLength(65);
    expect(service.listBrokers({ removalTier: 'basic' })).toHaveLength(47);
    expect(service.listBrokers({ removalTier: 'sensitive' })).toHaveLength(18);
    for (const b of brokers) {
      expect(b, b.name).toMatchObject({ exposedFields: [], exposedDataPreview: {}, lastScannedAt: '', isCustom: false });
      expect(b.requiredInfoToRemove.length, b.name).toBeGreaterThan(0);
      expect(b.sharingRiskNote, b.name).not.toBe('');
    }
  });

  it('has no aliases, breaches, spam, rules or activity', () => {
    expect(service.listAliases()).toEqual([]);
    expect(service.listBreaches()).toEqual([]);
    const { recentEvents, rules, stats } = service.getCallGuardOverview();
    expect(recentEvents).toEqual([]);
    expect(rules).toEqual([]);
    expect(stats).toMatchObject({ blockedTotal: 0, screenedTotal: 0, allowedTotal: 0 });
    expect(service.getMonitoringSettings()).toMatchObject({ lastFullScanAt: null, nextScheduledScanAt: null });
    expect(service.getOverview().recentActivity).toEqual([]);
  });

  it('scores 0 until the profile is set up', () => {
    const overview = service.getOverview();
    expect(overview).toMatchObject({
      isProfileConfigured: false,
      isDemoMode: false,
      privacyScore: 0,
      basicOpenCount: 0,
      sensitiveOpenCount: 0,
      estimatedCompletionDate: null,
    });
    expect(Object.values(overview.scoreBreakdown).map((c) => c.score)).toEqual([0, 0, 0, 0]);
    expectConsistentScore();
    service.updateProfile({ fullName: NAME });
    expect(service.getOverview().privacyScore).toBeGreaterThan(0);
    expectConsistentScore();
  });

  it.each<[string, () => unknown]>([
    ['exposure scan', () => service.runExposureScan()],
    ['relisting check', () => service.runRescanCheck()],
    ['single re-check', () => service.rescanBroker('brk_spokeo')],
    ['manual check', () => service.recordManualCheck('brk_spokeo', { verdict: 'clear' })],
    ['opt-out email', () => service.getEmailOptOutPayload('brk_acxiom')],
    ['dark web scan', () => service.runDarkWebScan()],
    ['removal request', () => service.requestRemoval('brk_spokeo')],
    ['confirmed removal request', () => service.requestRemoval('brk_whitepages', { confirmSensitiveSharing: true })],
    ['bulk removal request', () => service.bulkRemoveExposed({ includeSensitive: true })],
    ['verification', () => service.completeVerification('brk_whitepages')],
    ['simulated broker response', () => service.simulateBrokerResponses()],
  ])('refuses a %s without a profile, and changes nothing', async (_name, run) => {
    const before = [service.getOverview(), service.listBrokers()];
    const attempt = async () => run();
    await expect(attempt()).rejects.toThrow(ConflictError);
    await expect(attempt()).rejects.toThrow(/Complete your Protected Profile/);
    expect([service.getOverview(), service.listBrokers()]).toEqual(before);
    expect(sites.requests).toEqual([]);
  });

  it('does not run scheduled rescans before there is something to check', async () => {
    clock += 365 * DAY_MS;
    expect(service.isRescanDue()).toBe(false);
    expect(service.updateMonitoringSettings({ frequency: 'monthly' }).nextScheduledScanAt).toBeNull();
    service.updateProfile({ fullName: NAME });
    expect(service.isRescanDue()).toBe(false);
    expect((await service.runExposureScan()).nextScheduledScanAt).toBe(iso(clock + 30 * DAY_MS));
  });

  it('only auto-submits basic brokers in the first scan', async () => {
    service.updateProfile({ fullName: NAME });
    service.updateMonitoringSettings({ autoSubmitRemovals: true });
    listEverywhere();
    const { newExposures, autoSubmittedCount } = await service.runExposureScan();
    const sensitive = newExposures.filter((b) => b.removalTier === 'sensitive');
    expect(sensitive.map((b) => b.id)).toEqual(['brk_whitepages']);
    expect(autoSubmittedCount).toBe(newExposures.length - 1);
    expect(broker('brk_whitepages').status).toBe('exposed');
    expect(service.listBrokers({ status: 'queued', removalTier: 'sensitive' })).toEqual([]);
  });

  describe.each<[string, ProfileUpdate, string]>([
    ['phone', { phones: ['+1 (415) 555-0142'] }, '+1 (415) 555-0142'],
    ['email', { emails: ['sam@example.com'] }, 'sam@example.com'],
    ['name', { fullName: NAME }, NAME],
    ['address', { addresses: ['9 Elm Street, Austin, TX 78701'] }, '9 Elm Street, Austin, TX 78701'],
  ])('with only one %s', (kind, input, value) => {
    it('sets up the profile and scans', async () => {
      expect(service.updateProfile(input)).toMatchObject({ ...input, isConfigured: true, isDemo: false });
      listEverywhere();
      const { brokersScanned, newExposures } = await service.runExposureScan();
      expect(brokersScanned).toBe(65);
      expect(newExposures.length).toBeGreaterThan(0);
      expect(idsWith('unscanned')).toEqual([]);
      expect(idsWith('exposed')).toHaveLength(newExposures.length);
      const basic = newExposures.find((b) => b.removalTier === 'basic')!;
      expect(service.requestRemoval(basic.id).status).toBe('queued');
      expectConsistentScore();
    });

    it('writes complete letters without private details', async () => {
      service.updateProfile({
        ...input,
        ssnLast4: '7391',
        driversLicenseState: 'NV',
        driversLicenseLast4: 'Q8Z6',
      });
      listEverywhere();
      await service.runExposureScan();
      for (const { id, name } of service.listBrokers()) {
        const { optOutLetter } = service.getBrokerDetail(id);
        expect(optOutLetter, name).toContain(value);
        expect(optOutLetter, name).not.toMatch(/undefined|null|NaN|[[\]{}]/);
        // No label or bullet without a value, and no label for a detail that was not entered.
        expect(optOutLetter, name).not.toMatch(/^(From|Full name|Year of birth): *$|^ *- *$|:\n\n(?=Please)/m);
        expect(optOutLetter.includes('Full name:'), name).toBe(kind === 'name');
        expect(optOutLetter, name).not.toContain('Year of birth');
        expect(optOutLetter, name).not.toMatch(/7391|Q8Z6/);
      }
    });
  });
});

describe('sensitive brokers', () => {
  /** Exposed in the demo data. */
  const ID = 'brk_instant-checkmate';

  it('are refused without confirmation, saying what they ask for', () => {
    const before = service.getBrokerDetail(ID);
    expect(before.broker).toMatchObject({ removalTier: 'sensitive', status: 'exposed' });
    for (const input of [undefined, {}, { confirmSensitiveSharing: false }]) {
      expect(() => service.requestRemoval(ID, input)).toThrow(ConflictError);
      expect(() => service.requestRemoval(ID, input)).toThrow(/requires private info \(.*Date of Birth.*\)/);
    }
    expect(service.getBrokerDetail(ID)).toEqual(before);
  });

  it('are requested with confirmation', () => {
    expect(service.requestRemoval(ID, { confirmSensitiveSharing: true })).toMatchObject({
      status: 'queued',
      requestSentAt: iso(START),
    });
    expect(latestEvent(ID).eventType).toBe('removal_requested');
  });

  it('need a new confirmation after a relisting', () => {
    expect(service.updateBroker('brk_beenverified', { status: 'relisted' }).status).toBe('relisted');
    expect(() => service.requestRemoval('brk_beenverified')).toThrow(ConflictError);
  });

  it('can be skipped, and requested later after all', () => {
    const skipped = service.skipBroker(ID, { reason: 'Will not share my date of birth' });
    expect(skipped).toMatchObject({ status: 'skipped', notes: 'Will not share my date of birth' });
    expect(skipped.exposedFields.length).toBeGreaterThan(0);
    expect(broker(ID)).toEqual(skipped);
    expect(latestEvent(ID)).toMatchObject({
      eventType: 'skipped_sharing',
      description: 'Will not share my date of birth',
    });
    expect(service.getOverview()).toMatchObject({ skippedBrokersCount: 1, brokersByStatus: { skipped: 1, exposed: 15 } });

    // Bulk requests respect the choice, even with the user's general consent.
    service.bulkRemoveExposed({ includeSensitive: true });
    expect(broker(ID).status).toBe('skipped');

    expect(() => service.requestRemoval(ID)).toThrow(/requires private info/);
    expect(broker(ID).status).toBe('skipped');
    expect(service.requestRemoval(ID, { confirmSensitiveSharing: true }).status).toBe('queued');
    expect(service.getOverview().skippedBrokersCount).toBe(0);
  });

  it('keep the user’s own note when skipped', () => {
    service.updateBroker(ID, { notes: 'My note' });
    expect(service.skipBroker(ID, { reason: 'Too much' }).notes).toBe('My note');
    expect(latestEvent(ID).description).toBe('Too much');
  });

  it('count neither for nor against the score while skipped', () => {
    const before = service.getOverview().scoreBreakdown.brokerRemoval.score;
    service.skipBroker(ID);
    const { privacyScore, scoreBreakdown } = service.getOverview();
    expect(scoreBreakdown.brokerRemoval.score).toBeGreaterThanOrEqual(before);
    expect(scoreBreakdown.brokerRemoval.explanation).toContain('1 skipped by you and not counted');
    expectConsistentScore();

    const withoutIt = computePrivacyScore({
      profile: service.getProfile(),
      brokers: service.listBrokers().filter((b) => b.id !== ID),
      aliases: service.listAliases(),
      breaches: service.listBreaches(),
      callGuard: service.getCallGuardOverview().settings,
    });
    expect(privacyScore).toBe(withoutIt.privacyScore);
    expect(scoreBreakdown.brokerRemoval.score).toBe(withoutIt.scoreBreakdown.brokerRemoval.score);
  });

  it.each(['brk_spokeo', 'brk_anywho'])('cannot skip %s, which has no open listing', (id) => {
    expect(() => service.skipBroker(id)).toThrow(ConflictError);
  });

  it('cannot be queued by hand to avoid the confirmation', () => {
    const waiting = 'brk_whitepages';
    const skipped = 'brk_equifax-marketing';
    service.skipBroker(skipped);
    for (const id of [ID, waiting, skipped]) {
      const before = service.getBrokerDetail(id);
      expect(() => service.updateBroker(id, { status: 'queued', notes: 'Sneaky' })).toThrow(/requires private info/);
      // The note is rolled back too.
      expect(service.getBrokerDetail(id)).toEqual(before);
    }
    expect(service.updateBroker('brk_nuwber', { status: 'queued' }).status).toBe('queued');
  });
});

describe('private profile details', () => {
  const PRIVATE = { ssnLast4: '7391', driversLicenseState: 'NV', driversLicenseLast4: 'Q8Z6' };

  it.each(['json', 'html'] as const)('are redacted in a %s report', (format) => {
    expect(service.updateProfile(PRIVATE)).toMatchObject(PRIVATE);
    const { content } = service.exportReport(format);
    // As a whole value or word: random ids elsewhere in the report may contain the same characters.
    expect(content).not.toMatch(/["> ](7391|Q8Z6)["< ]/);
    if (format === 'json') {
      expect((JSON.parse(content) as PrivacyReport).profile).toMatchObject({
        ssnLast4: '••••',
        driversLicenseState: 'NV',
        driversLicenseLast4: '••••',
      });
    } else {
      expect(content).toContain('<td>SSN last 4</td><td>••••</td>');
      expect(content).toContain('<td>Driver’s license last 4</td><td>••••</td>');
    }
    // Only the copy in the report is redacted.
    expect(service.getProfile()).toMatchObject(PRIVATE);
  });

  it('never appear in letters, even to brokers that ask for them', () => {
    service.updateProfile(PRIVATE);
    const asking = service.listBrokers().filter((b) => b.requiredInfoToRemove.includes('SSN Last 4'));
    expect(asking.length).toBeGreaterThan(0);
    for (const { id, name } of service.listBrokers()) {
      const { optOutLetter } = service.getBrokerDetail(id);
      expect(optOutLetter, name).not.toMatch(/7391|Q8Z6/);
      // At most the year of birth.
      expect(optOutLetter, name).not.toContain(service.getProfile().dob);
    }
  });

  it('can be cleared', () => {
    service.updateProfile(PRIVATE);
    const cleared = service.updateProfile({ ssnLast4: '', driversLicenseState: '', driversLicenseLast4: '' });
    for (const profile of [cleared, service.getProfile()]) {
      expect(profile.ssnLast4).toBeUndefined();
      expect(profile.driversLicenseState).toBeUndefined();
      expect(profile.driversLicenseLast4).toBeUndefined();
    }
    expect(service.exportReport('html').content).not.toContain('Verification details on file');
    const { profile } = JSON.parse(service.exportReport('json').content) as PrivacyReport;
    expect(profile).not.toHaveProperty('ssnLast4');
    expect(profile).not.toHaveProperty('driversLicenseLast4');
  });

  it('are limited to the last 4 characters', () => {
    for (const input of [
      { ssnLast4: '123-45-7391' },
      { ssnLast4: '739' },
      { ssnLast4: '••••' },
      { driversLicenseLast4: 'D1234567' },
      { driversLicenseState: 'ZZ' },
    ]) {
      expect(() => service.updateProfile(input)).toThrow(ValidationError);
    }
    expect(service.updateProfile({ driversLicenseState: 'nv', driversLicenseLast4: 'q8z6' })).toMatchObject({
      driversLicenseState: 'NV',
      driversLicenseLast4: 'Q8Z6',
    });
  });
});

describe('switching between demo data and a fresh start', () => {
  it('replaces the user’s data with the demo data', async () => {
    startFresh();
    service.updateProfile({ fullName: 'Sam Rivera', ssnLast4: '7391' });
    await service.runExposureScan();
    service.createAlias({ label: 'Mine' });

    expect(service.loadDemoData()).toMatchObject({
      isDemoMode: true,
      isProfileConfigured: true,
      totalBrokers: 65,
      brokersByStatus: { exposed: 16, unscanned: 0 },
    });
    expect(service.getProfile()).toMatchObject({ fullName: 'Alex Mercer', isDemo: true });
    expect(service.getProfile().ssnLast4).toBeUndefined();
    expect(service.listAliases()).toHaveLength(8);
    expect(service.listAliases({ search: 'mine' })).toEqual([]);
    expect(service.listBreaches()).toHaveLength(6);
  });

  it('erases everything on reset, including settings and custom brokers', async () => {
    service.saveSmtpSettings({ host: 'smtp.example.com' }, 'c2VjcmV0');
    service.addCustomBroker({ name: 'Example Finder', domain: 'example-finder.com', category: 'people_search' });
    service.updateMonitoringSettings({ autoSubmitRemovals: true });
    service.updateCallGuardSettings({ callScreeningEnabled: false });

    expect(service.resetToFresh()).toMatchObject({ isConfigured: false, isDemo: false, fullName: '', emails: [] });
    expect(service.listAliases()).toEqual([]);
    expect(service.listBreaches()).toEqual([]);
    expect(service.listBrokers()).toHaveLength(65);
    expect(idsWith('unscanned')).toHaveLength(65);
    expect(service.getOverview()).toMatchObject({ privacyScore: 0, recentActivity: [], blockedSpamCount: 0 });
    expect(service.getMonitoringSettings()).toMatchObject({ autoSubmitRemovals: false, lastFullScanAt: null });
    expect(service.getCallGuardOverview()).toMatchObject({ settings: { callScreeningEnabled: true }, rules: [] });
    expect(service.getSmtpSettings()).toMatchObject({ host: '', hasPassword: false });
    expect(service.getEncryptedSmtpPassword()).toBeNull();
    await expect(service.runExposureScan()).rejects.toThrow(ConflictError);
  });

  it('leaves the same state on reset as a first run', () => {
    const state = () => [
      service.getProfile(),
      service.getOverview(),
      service.listBrokers(),
      service.getMonitoringSettings(),
      service.getCallGuardOverview(),
    ];
    service.resetToFresh();
    const afterReset = state();
    startFresh();
    expect(afterReset).toEqual(state());
  });
});

describe('opening an existing database', () => {
  const SCHEMA_V1 = readFileSync(join(import.meta.dirname, 'fixtures', 'schema-v1.sql'), 'utf8');
  const LONG_AGO = '2026-01-05T09:00:00.000Z';
  let dir: string;
  let dbPath: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cloaked-migration-test-'));
    dbPath = join(dir, 'cloaked.db');
  });
  // The outer afterEach has not run yet, and Windows cannot delete an open file.
  afterEach(() => {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const open = (seedMode?: 'fresh' | 'demo') => {
    service.close();
    service = new CloakedService({ dbPath, seedMode, now: () => new Date(clock), random: () => roll, fetchImpl: sites.fetchImpl });
  };

  const columnsOf = (table: string) => {
    const db = new DatabaseSync(dbPath, { readOnly: true });
    const columns = db.prepare(`PRAGMA table_info(${table})`).all().map((column) => String(column.name));
    const version = Number(db.prepare('PRAGMA user_version').get()!.user_version);
    db.close();
    return { columns, version };
  };

  /** Writes the kind of database that version 1 left behind, with two catalog brokers and one of the user's own. */
  function createV1Database({ fullName = 'Alex Mercer', email = 'alex.mercer@example.com' } = {}) {
    const db = new DatabaseSync(dbPath);
    db.exec(SCHEMA_V1);
    db.prepare("INSERT INTO profile VALUES ('primary', ?, '[]', '1991-06-14', ?, ?, ?, '[]', ?)").run(
      fullName,
      JSON.stringify(['1482 Alder Street, Oakland, CA 94607']),
      JSON.stringify(['+1 (415) 555-0137']),
      JSON.stringify([email]),
      LONG_AGO,
    );
    const insertBroker = db.prepare(
      `INSERT INTO brokers (id, name, domain, category, risk_level, status, opt_out_method, avg_removal_days,
         exposed_fields, exposed_data_preview, last_scanned_at, removed_at, reappearance_count, is_custom, notes)
       VALUES (?, ?, ?, 'people_search', 'high', ?, ?, 7, '["Full Name"]', '{"Full Name":"Alex Mercer"}', ?, ?, ?, ?, ?)`,
    );
    insertBroker.run('brk_spokeo', 'Spokeo', 'spokeo.com', 'removed', 'automated_form', LONG_AGO, LONG_AGO, 2, 0, 'Took two tries');
    insertBroker.run('brk_whitepages', 'Whitepages', 'whitepages.com', 'exposed', 'manual_verification', LONG_AGO, null, 0, 0, null);
    insertBroker.run('brk_mine', 'My Find', 'my-find.example', 'exposed', 'ccpa_email', LONG_AGO, null, 0, 1, null);
    db.prepare("INSERT INTO broker_events VALUES ('evt_1', 'brk_spokeo', 'removal_confirmed', 'Removal confirmed', 'Gone', ?)").run(
      LONG_AGO,
    );
    db.prepare(
      `INSERT INTO aliases (id, label, category, email, phone, username, password, status, forward_email, forward_sms, created_at)
       VALUES ('als_1', 'Bookshop', 'shopping', 'bookshop@cloaked.id', '+1 (415) 555-0112', 'reader_1', 'v1-password', 'active', 1, 0, ?)`,
    ).run(LONG_AGO);
    db.exec(`
      INSERT INTO call_guard_settings VALUES ('primary', 1, 1, 0, 1, 1, 'strict', 'Who is it?');
      INSERT INTO monitoring_settings VALUES ('primary', 1, 'monthly', 0, 1, 1, '${LONG_AGO}', NULL);
    `);
    db.close();
  }

  it('upgrades version 1 and fills in what later versions added', () => {
    createV1Database();
    expect(columnsOf('brokers')).toMatchObject({ version: 1 });
    expect(columnsOf('brokers').columns).not.toContain('removal_tier');
    expect(columnsOf('profile').columns).not.toContain('is_configured');

    open();
    expect(columnsOf('brokers').version).toBe(8);
    expect(broker('brk_spokeo')).toMatchObject({ hasPublicSearch: true, privacyEmail: undefined, lastCheckOutcome: undefined });
    expect(broker('brk_spokeo').lastCheckNote).toContain('simulated');
    expect(broker('brk_mine')).toMatchObject({ hasPublicSearch: true, lastCheckNote: undefined });
    expect(service.getProfile()).toMatchObject({ isConfigured: true, isDemo: true, employers: [] });
    expect(service.getProfile().ssnLast4).toBeUndefined();

    for (const id of ['brk_spokeo', 'brk_whitepages']) {
      const { removalTier, requiredInfoToRemove, sharingRiskNote } = BROKER_CATALOG.find((b) => b.id === id)!;
      expect(broker(id)).toMatchObject({ removalTier, requiredInfoToRemove, sharingRiskNote });
    }
    expect([broker('brk_spokeo').removalTier, broker('brk_whitepages').removalTier]).toEqual(['basic', 'sensitive']);
    expect(broker('brk_mine')).toMatchObject({
      removalTier: 'basic',
      requiredInfoToRemove: CUSTOM_REQUIRED_INFO,
      sharingRiskNote: CUSTOM_SHARING_NOTE.basic,
    });
  });

  it('upgrades version 2 and marks brokers without a public search', () => {
    // A current database without what versions 3 to 8 added is what version 2 left behind.
    open();
    service.close();
    const db = new DatabaseSync(dbPath);
    removeV6(db);
    db.exec(`
      DROP TABLE safety_settings;
      DROP TABLE smtp_settings;
      ALTER TABLE brokers DROP COLUMN privacy_email;
      ALTER TABLE brokers DROP COLUMN has_public_search;
      ALTER TABLE brokers DROP COLUMN last_check_outcome;
      ALTER TABLE brokers DROP COLUMN last_check_note;
      ALTER TABLE brokers DROP COLUMN checked_url;
      DROP TABLE registry_sync_state;
      ALTER TABLE brokers DROP COLUMN opt_out_url;
      ALTER TABLE brokers DROP COLUMN instructions_md;
      ALTER TABLE brokers DROP COLUMN requires_captcha;
      ALTER TABLE brokers DROP COLUMN requires_id;
      ALTER TABLE brokers DROP COLUMN requires_phone;
      ALTER TABLE brokers DROP COLUMN charges_fee;
      ALTER TABLE brokers DROP COLUMN last_verified_at;
      ALTER TABLE brokers DROP COLUMN registry_source;
      PRAGMA user_version = 2;
    `);
    db.close();
    open();
    expect(columnsOf('brokers').version).toBe(8);
    for (const { id, hasPublicSearch, privacyEmail } of BROKER_CATALOG) {
      expect(broker(id), id).toMatchObject({ hasPublicSearch, privacyEmail });
    }
    expect(broker('brk_acxiom')).toMatchObject({ hasPublicSearch: false, privacyEmail: 'privacy@acxiom.com' });
    expect(service.getSmtpSettings()).toMatchObject({ enabled: false, hasPassword: false });
  });

  it('keeps every existing row', () => {
    createV1Database();
    open();
    expect(service.getProfile()).toMatchObject({
      fullName: 'Alex Mercer',
      dob: '1991-06-14',
      addresses: ['1482 Alder Street, Oakland, CA 94607'],
      phones: ['+1 (415) 555-0137'],
      emails: ['alex.mercer@example.com'],
      updatedAt: LONG_AGO,
    });
    expect(service.listBrokers().map((b) => b.id).sort()).toEqual(['brk_mine', 'brk_spokeo', 'brk_whitepages']);
    const { broker: spokeo, events } = service.getBrokerDetail('brk_spokeo');
    expect(spokeo).toMatchObject({
      status: 'removed',
      removedAt: LONG_AGO,
      reappearanceCount: 2,
      notes: 'Took two tries',
      exposedFields: ['Full Name'],
    });
    expect(events).toMatchObject([{ id: 'evt_1', eventType: 'removal_confirmed', createdAt: LONG_AGO }]);
    expect(broker('brk_mine')).toMatchObject({ isCustom: true, status: 'exposed' });
    expect(service.listAliases()).toMatchObject([{ id: 'als_1', password: 'v1-password', forwardSms: false }]);
    expect(service.getCallGuardOverview().settings).toMatchObject({ sensitivity: 'strict' });
    expect(service.getMonitoringSettings()).toMatchObject({ frequency: 'monthly', lastFullScanAt: LONG_AGO });
  });

  it('works with the upgraded data, and upgrades only once', () => {
    createV1Database();
    open();
    expect(() => service.requestRemoval('brk_whitepages')).toThrow(/requires private info/);
    service.skipBroker('brk_whitepages');
    service.updateProfile({ employers: ['Example Co'], ssnLast4: '7391' });
    const before = [service.getProfile(), service.listBrokers()];
    open('demo');
    expect([service.getProfile(), service.listBrokers()]).toEqual(before);
    expect(service.getProfile().isDemo).toBe(false);
  });

  it('does not take a real person for the demo profile', () => {
    createV1Database({ fullName: 'Sam Rivera', email: 'sam@example.com' });
    open();
    expect(service.getProfile()).toMatchObject({ fullName: 'Sam Rivera', isConfigured: true, isDemo: false });
  });

  it('refuses a database from a newer version', () => {
    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA user_version = 99;');
    db.close();
    expect(() => open()).toThrow(/newer than this build supports/);
  });
});
