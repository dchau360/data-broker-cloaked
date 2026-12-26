import { describe, expect, it } from 'vitest';
import { previewExposure } from '../core/exposure';
import { buildChecklist, toChecklistProfile, toExposedDetails } from '../shared/exposed-details';
import type { ProtectedProfile } from '../shared/types';

const PROFILE: ProtectedProfile = {
  id: 'default',
  isConfigured: true,
  isDemo: false,
  fullName: 'Sam Rivera',
  formerNames: ['Sam Ortiz'],
  dob: '1988-04-12',
  emails: ['new@example.com', 'old@example.org'],
  phones: ['+1 512 555 0101', '+1 512 555 0102'],
  addresses: ['9 Elm St, Austin, TX 78701', '305 Birchwood Ln, Austin, TX 78702', '7 Oak Ave, Dallas, TX 75201'],
  relatives: ['Ana Rivera', 'Leo Rivera'],
  employers: [],
  ssnLast4: '7391',
  driversLicenseLast4: 'Q8Z6',
  updatedAt: '',
};
const EMPTY = { exposedFields: [], exposedDataPreview: {} };

/** What saving an untouched checklist would store. */
const resave = (exposedDataPreview: Record<string, string>, exposedFields = Object.keys(exposedDataPreview)) => {
  const checklist = buildChecklist(PROFILE, { exposedFields, exposedDataPreview });
  return toExposedDetails(checklist, new Set(checklist.checkedIds)).matchedPreview;
};

describe('exposed details checklist', () => {
  it('never carries SSN or driver’s license digits', () => {
    expect(JSON.stringify(toChecklistProfile(PROFILE))).not.toMatch(/7391|Q8Z6/);
  });

  it('offers each value the user entered, and the other common listings', () => {
    const { profileItems, otherItems, checkedIds } = buildChecklist(PROFILE, EMPTY);
    expect(profileItems.map(({ label, value }) => `${label}: ${value}`)).toEqual([
      'Full Name: Sam Rivera',
      'Former Name: Sam Ortiz',
      'Email Address: new@example.com',
      'Email Address: old@example.org',
      'Phone Number: +1 512 555 0101',
      'Phone Number: +1 512 555 0102',
      'Current Address: 9 Elm St, Austin, TX 78701',
      'Previous Address: 305 Birchwood Ln, Austin, TX 78702',
      'Previous Address: 7 Oak Ave, Dallas, TX 75201',
      'Date of Birth: 1988-04-12',
      'Relatives: Ana Rivera, Leo Rivera',
    ]);
    // Without those the profile has a value for.
    expect(otherItems.map(({ label }) => label)).toEqual([
      'Property Records',
      'Court Records',
      'Employer / Job',
      'Social Profiles',
      'Income Estimate',
    ]);
    expect(checkedIds).toEqual([]);
  });

  it('joins the ticked values of one field', () => {
    const checklist = buildChecklist(PROFILE, EMPTY);
    const ticked = [...checklist.profileItems, ...checklist.otherItems].filter(({ field }) =>
      ['Email Address', 'Court Records'].includes(field),
    );
    expect(toExposedDetails(checklist, new Set(ticked.map(({ id }) => id)))).toEqual({
      matchedFields: ['Email Address', 'Court Records'],
      matchedPreview: { 'Email Address': 'new@example.com · old@example.org', 'Court Records': 'Listed' },
    });
  });

  it('starts with what was saved before', () => {
    const saved = { 'Email Address': 'old@example.org', 'Past Addresses': '7 Oak Ave, Dallas, TX 75201', Employer: 'Listed' };
    expect(resave(saved)).toEqual(saved);
  });

  it('recognizes the masked values of a scan', () => {
    const fields = ['Full Name', 'Email Address', 'Phone Number', 'Current Address', 'Past Addresses', 'Date of Birth', 'Relatives'];
    expect(resave(previewExposure(fields, PROFILE))).toEqual({
      'Full Name': 'Sam Rivera',
      'Email Address': 'new@example.com',
      'Phone Number': '+1 512 555 0101',
      'Current Address': '9 Elm St, Austin, TX 78701',
      'Past Addresses': '305 Birchwood Ln, Austin, TX 78702 · 7 Oak Ave, Dallas, TX 75201',
      'Date of Birth': '1988-04-12',
      Relatives: 'Ana Rivera, Leo Rivera',
    });
    expect(resave({ 'Full Name': 'Sam Ortiz' })).toEqual({ 'Former Names': 'Sam Ortiz' });
  });

  it('keeps what it has no item for', () => {
    const saved = {
      'Email Address': 'old@example.org · gone@example.net',
      'City & State': 'Austin, TX',
      'Court Records': 'Name-matched records offered for sale',
    };
    expect(resave(saved)).toEqual(saved);
    expect(resave({}, ['Photo', 'Full Name', 'Phone Number'])).toEqual({
      'Full Name': 'Sam Rivera',
      'Phone Number': 'Listed',
      Photo: 'Listed',
    });
  });
});
