import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ValidationError } from '../core/schemas';
import { CloakedService, NotFoundError } from '../core/service';
import { nextUnsubmittedEmail, submissionProgress, submittableEmails } from '../shared/email-submissions';
import { MANUAL_CHECK_VERDICTS } from '../shared/types';
import { removeV8 } from './fixtures/downgrade';
import { fakeSites } from './fixtures/fake-sites';

const START = Date.parse('2026-03-10T12:00:00.000Z');
const HOUR_MS = 3_600_000;
const EMAILS = ['Sam@Example.com', 'work@example.com', 'old@example.com'];
const ID = 'brk_radaris';

let clock: number;
let service: CloakedService;

const open = (dbPath = ':memory:') =>
  new CloakedService({ dbPath, now: () => new Date(clock), fetchImpl: fakeSites().fetchImpl });
const broker = (id = ID) => service.getBrokerDetail(id).broker;
const events = (id = ID) => service.getBrokerDetail(id).events;
const emailsOf = (id = ID) => broker(id).submittedEmails.map(({ email }) => email);
const at = (hours: number) => new Date(START + hours * HOUR_MS).toISOString();

beforeEach(() => {
  clock = START;
  service = open();
  service.updateProfile({ fullName: 'Sam Rivera', emails: EMAILS });
});
afterEach(() => service.close());

describe('recordEmailSubmission', () => {
  it('records each email once, the latest first, and leaves the status alone', () => {
    expect(broker().submittedEmails).toEqual([]);
    const { status, requestSentAt } = broker();
    service.recordEmailSubmission(ID, { email: ' Sam@Example.com ' });
    clock += HOUR_MS;
    const updated = service.recordEmailSubmission(ID, { email: 'work@example.com', method: 'manual' });
    expect(updated.submittedEmails).toEqual([
      { email: 'work@example.com', submittedAt: at(1), method: 'manual' },
      { email: 'sam@example.com', submittedAt: at(0), method: 'guided_form' },
    ]);
    expect(updated).toMatchObject({ status, requestSentAt });
    expect(broker()).toEqual(updated);
    expect(service.listBrokers().find((b) => b.id === ID)).toEqual(updated);
    expect(emailsOf('brk_spokeo')).toEqual([]);
  });

  it('updates the time and method when an email is submitted again', () => {
    service.recordEmailSubmission(ID, { email: 'sam@example.com' });
    clock += HOUR_MS;
    service.recordEmailSubmission(ID, { email: 'work@example.com' });
    clock += HOUR_MS;
    expect(service.recordEmailSubmission(ID, { email: 'SAM@example.com', method: 'smtp' }).submittedEmails).toEqual([
      { email: 'sam@example.com', submittedAt: at(2), method: 'smtp' },
      { email: 'work@example.com', submittedAt: at(1), method: 'guided_form' },
    ]);
  });

  it('is in the timeline, but is not another request in the trend', () => {
    service.recordEmailSubmission(ID, { email: 'sam@example.com' });
    expect(events()[0]).toMatchObject({ eventType: 'status_changed', title: 'Email submitted', createdAt: at(0) });
    expect(events()[0]!.description).toBe('Submitted sam@example.com via the opt-out form');
    expect(service.getOverview().removalTrend.daily.at(-1)!.requested).toBe(0);
  });

  it('refuses invalid input and unknown brokers', () => {
    expect(() => service.recordEmailSubmission(ID, { email: 'nobody' })).toThrow(ValidationError);
    expect(() => service.recordEmailSubmission(ID, { email: 'a@example.com', method: 'fax' as 'smtp' })).toThrow(ValidationError);
    expect(() => service.recordEmailSubmission('brk_none', { email: 'a@example.com' })).toThrow(NotFoundError);
    expect(events()).toEqual([]);
  });
});

describe('removeEmailSubmission', () => {
  it('takes back one email of one broker', () => {
    for (const id of [ID, 'brk_spokeo']) for (const email of EMAILS) service.recordEmailSubmission(id, { email });
    expect(service.removeEmailSubmission(ID, 'SAM@example.com').submittedEmails).toHaveLength(2);
    expect(emailsOf()).not.toContain('sam@example.com');
    expect(emailsOf('brk_spokeo')).toHaveLength(3);
    expect(events()[0]).toMatchObject({ title: 'Email unmarked' });
  });

  it('does nothing when there is nothing to take back', () => {
    expect(service.removeEmailSubmission(ID, 'sam@example.com').submittedEmails).toEqual([]);
    expect(events()).toEqual([]);
    expect(() => service.removeEmailSubmission('brk_none', 'sam@example.com')).toThrow(NotFoundError);
  });
});

describe('automatic recording', () => {
  it('comes with an opt-out in the guided browser, as one event', () => {
    const updated = service.recordManualCheck(ID, { verdict: 'in_progress', email: 'Sam@Example.com', note: 'Done' });
    expect(updated).toMatchObject({
      status: 'in_progress',
      lastCheckNote: 'Done',
      submittedEmails: [{ email: 'sam@example.com', submittedAt: at(0), method: 'guided_form' }],
    });
    expect(broker()).toEqual(updated);
    expect(events()).toHaveLength(1);
    expect(events()[0]!.description).toContain('Email submitted: sam@example.com');
  });

  it('does not come with another verdict, or without an email', () => {
    for (const verdict of MANUAL_CHECK_VERDICTS) {
      service.recordManualCheck(ID, { verdict, ...(verdict !== 'in_progress' && { email: 'sam@example.com' }) });
      expect(emailsOf(), verdict).toEqual([]);
    }
  });

  it('comes with an opt-out email, for the addresses that the letter gives', () => {
    const { body } = service.getEmailOptOutPayload('brk_acxiom');
    expect(EMAILS.filter((email) => body.includes(email))).toEqual(['Sam@Example.com']);
    expect(service.markEmailOptOutSent('brk_acxiom', 'privacy@acxiom.com', 'mailto').submittedEmails).toEqual([
      { email: 'sam@example.com', submittedAt: at(0), method: 'mailto' },
    ]);

    // The user saw another address on this listing, so the letter names both.
    service.recordManualCheck(ID, { verdict: 'exposed', matchedPreview: { 'Email Address': 'old@example.com' } });
    service.markEmailOptOutSent(ID, 'privacy@radaris.com', 'smtp');
    expect(emailsOf().sort()).toEqual(['old@example.com', 'sam@example.com']);
  });

  it.each(['brk_acxiom', 'brk_lexisnexis'])('records exactly what the letter to %s gives', (id) => {
    const { body } = service.getEmailOptOutPayload(id, 'privacy@example.org');
    const given = EMAILS.filter((email) => body.includes(email)).map((email) => email.toLowerCase());
    service.markEmailOptOutSent(id, 'privacy@example.org', 'mailto');
    expect(emailsOf(id).sort()).toEqual(given.sort());
  });

  it('records the alias instead while one is in use, or the address it is told', () => {
    const { email } = service.createAlias({ label: 'Opt-outs', email: 'OptOuts@alias.example' });
    service.updateSafetySettings({ useAliasForOptOuts: true });
    service.markEmailOptOutSent('brk_acxiom', 'privacy@acxiom.com', 'smtp', '<1@example.com>');
    expect(broker('brk_acxiom').submittedEmails).toEqual([{ email: email.toLowerCase(), submittedAt: at(0), method: 'smtp' }]);
    service.markEmailOptOutSent(ID, 'privacy@radaris.com', 'mailto', undefined, 'work@example.com');
    expect(emailsOf()).toEqual(['work@example.com']);
  });

  it('has nothing to record for a profile without an email', () => {
    service.updateProfile({ emails: [] });
    expect(service.markEmailOptOutSent('brk_acxiom', 'privacy@acxiom.com', 'mailto')).toMatchObject({
      status: 'in_progress',
      submittedEmails: [],
    });
  });
});

describe('keeping submissions', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cloaked-submissions-test-'));
    service.close();
    service = open(join(dir, 'cloaked.db'));
    service.updateProfile({ fullName: 'Sam Rivera', emails: EMAILS });
  });
  afterEach(() => {
    service.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const reopen = (change?: (db: DatabaseSync) => void) => {
    service.close();
    const dbPath = join(dir, 'cloaked.db');
    const db = new DatabaseSync(dbPath);
    change?.(db);
    const version = db.prepare('PRAGMA user_version').get()!.user_version;
    db.close();
    service = open(dbPath);
    return version;
  };

  it('upgrades version 7, and keeps every row', () => {
    service.recordManualCheck(ID, { verdict: 'in_progress' });
    service.updateSafetySettings({ autoFillOnGuidedLoad: false });
    const state = () => [service.getProfile(), service.listBrokers(), events(), service.getSafetySettings()];
    const before = state();

    expect(reopen(removeV8)).toBe(7);
    expect(state()).toEqual(before);
    service.recordEmailSubmission(ID, { email: 'sam@example.com' });
    expect(reopen()).toBe(8);
    expect(emailsOf()).toEqual(['sam@example.com']);
  });

  it('keeps them through a registry sync and a status change, and drops them with the workspace', async () => {
    service.recordEmailSubmission('brk_spokeo', { email: 'sam@example.com' });
    await service.syncBrokerRegistry({ source: 'bundled' });
    service.updateBroker('brk_spokeo', { status: 'removed' });
    expect(emailsOf('brk_spokeo')).toEqual(['sam@example.com']);
    service.resetToFresh();
    expect(emailsOf('brk_spokeo')).toEqual([]);
  });

  it('deletes them with their broker', () => {
    service.recordEmailSubmission(ID, { email: 'sam@example.com' });
    let left: unknown;
    reopen((db) => {
      db.exec(`PRAGMA foreign_keys = ON; DELETE FROM brokers WHERE id = '${ID}';`);
      left = db.prepare('SELECT COUNT(*) AS n FROM broker_email_submissions').get();
    });
    expect(left).toEqual({ n: 0 });
  });
});

describe('progress', () => {
  const submitted = (...emails: string[]) => emails.map((email) => ({ email, submittedAt: at(0) }));

  it('finds the next email whatever its case', () => {
    expect(nextUnsubmittedEmail(EMAILS, [])).toBe('Sam@Example.com');
    expect(nextUnsubmittedEmail(EMAILS, submitted('sam@example.com', 'old@example.com'))).toBe('work@example.com');
    expect(nextUnsubmittedEmail(EMAILS, submitted(...EMAILS.map((email) => email.toLowerCase())))).toBeUndefined();
    expect(nextUnsubmittedEmail([], [])).toBeUndefined();
  });

  it('lists each email of the profile once', () => {
    expect(submittableEmails(['a@example.com', ' ', 'A@Example.com', ' b@example.com '])).toEqual(['a@example.com', 'b@example.com']);
  });

  it('counts the profile’s own emails, and lists the others', () => {
    const progress = submissionProgress(EMAILS, submitted('sam@example.com', 'alias@example.org'));
    expect(progress).toMatchObject({ emails: EMAILS, submittedCount: 1, isComplete: false, others: [{ email: 'alias@example.org' }] });
    expect(submissionProgress(['a@example.com'], submitted('a@example.com')).isComplete).toBe(true);
    expect(submissionProgress([], submitted('a@example.com'))).toMatchObject({ submittedCount: 0, isComplete: false });
  });
});
