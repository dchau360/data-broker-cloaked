import type { DataBroker, LookupKind, ProtectedProfile } from '../shared/types';
import { previewValues } from '../shared/exposed-details';
import { primaryIdentifier } from './exposure';

const STATE_LAWS: Record<string, string> = {
  CA: 'the California Consumer Privacy Act as amended by the CPRA (Cal. Civ. Code § 1798.100 et seq.), including the right to delete (§ 1798.105) and the right to opt out of sale and sharing (§ 1798.120)',
  VA: 'the Virginia Consumer Data Protection Act (Va. Code § 59.1-575 et seq.)',
  CO: 'the Colorado Privacy Act (C.R.S. § 6-1-1301 et seq.)',
  CT: 'the Connecticut Data Privacy Act (Conn. Gen. Stat. § 42-515 et seq.)',
  TX: 'the Texas Data Privacy and Security Act (Tex. Bus. & Com. Code § 541.001 et seq.)',
  OR: 'the Oregon Consumer Privacy Act (ORS 646A.570 et seq.)',
};

const stateOf = (address = ''): string | undefined =>
  /,\s*([A-Z]{2})\s+\d{5}(?:-\d{4})?\s*$/.exec(address)?.[1];

const bullets = (label: string, values: string[]) =>
  values.length ? [`${label}:`, ...values.map((v) => `  - ${v}`)] : [];

/** The profile's values that the user saw on the listing. What a scan found is masked, so it is not among them. */
function seenOnListing(broker: DataBroker, field: string, values: string[]): string[] {
  const shown = previewValues(broker.exposedDataPreview[field]);
  return values.filter((value) => shown.includes(value));
}

/**
 * The profile's email addresses that the letter gives when no alias is in use: the first one, and any others that the
 * user saw on the listing. `sensitive` brokers get all of them if none was seen.
 */
export function emailsInLetter(broker: DataBroker, { emails }: Pick<ProtectedProfile, 'emails'>): string[] {
  const seen = seenOnListing(broker, 'Email Address', emails);
  if (broker.removalTier === 'sensitive' && !seen.length) return emails;
  return [...emails.slice(0, 1), ...seen.filter((email) => email !== emails[0])];
}

/**
 * The details that let the broker find the records, and no more. `basic` brokers get the name, one email
 * address and, if it is listed, the current address. `sensitive` ones also get what they list or ask for,
 * but only the year of birth, and never SSN or driver's license digits. Where the user ticked exactly which
 * emails, phones or addresses a listing shows, both get those, as they are what the records are filed under.
 * Without a name, the letter names
 * the sender by another identifier, which is added here if it would otherwise be missing. With an alias, the
 * profile passed in has no email addresses, so none of them can end up in the letter.
 */
function identifyingDetails(broker: DataBroker, profile: ProtectedProfile): string[] {
  const isListed = (field: string) => broker.exposedFields.includes(field);
  const currentAddress = profile.addresses.slice(0, 1);
  const seenPhones = seenOnListing(broker, 'Phone Number', profile.phones);
  const seenPastAddresses = seenOnListing(broker, 'Past Addresses', profile.addresses.slice(1));
  const emails = emailsInLetter(broker, profile);
  if (broker.removalTier === 'basic') {
    return [
      ...bullets('Address', isListed('Current Address') ? currentAddress : []),
      ...bullets('Previous address', seenPastAddresses),
      ...bullets('Phone number', seenPhones),
      ...bullets('Other email address in your records', emails.slice(1)),
      ...bullets('Email address', emails.slice(0, 1)),
    ];
  }

  const asksFor = (field: string) => broker.requiredInfoToRemove.includes(field);
  const wants = (field: string) => isListed(field) || asksFor(field);
  return [
    ...bullets('Former names', profile.formerNames),
    ...(profile.dob && asksFor('Date of Birth') ? [`Year of birth: ${profile.dob.slice(0, 4)}`] : []),
    ...bullets('Addresses', [
      ...(wants('Current Address') ? currentAddress : []),
      ...(seenPastAddresses.length ? seenPastAddresses : wants('Past Addresses') ? profile.addresses.slice(1) : []),
    ]),
    ...bullets('Phone numbers', seenPhones.length ? seenPhones : wants('Phone Number') ? profile.phones : []),
    ...bullets('Email addresses', emails),
  ];
}

const IDENTIFIER_NOUNS: Record<LookupKind, string> = {
  name: 'name',
  email: 'email address',
  phone: 'phone number',
  address: 'postal address',
};

const SEPARATE_VERIFICATION =
  'This letter deliberately leaves out my full date of birth and any Social Security, driver’s license and other government ID details. If the law requires you to verify my identity further, tell me exactly what you need and why. I will provide it separately, redacted and through a secure channel, only if I approve that request.';

export const OPT_OUT_SUBJECT = 'Request to delete my personal information and opt out of its sale';

/** Builds a plain-text erasure notice under the law of the profile's current state, plus GDPR. */
export function buildOptOutLetter(broker: DataBroker, profile: ProtectedProfile, now: Date, aliasEmail?: string): string {
  const { sender, body } = buildOptOutBody(broker, profile, aliasEmail);
  return [
    `Date: ${now.toISOString().slice(0, 10)}`,
    `To: Privacy Officer, ${broker.name} (${broker.domain})`,
    `From: ${sender}`,
    `Subject: ${OPT_OUT_SUBJECT}`,
    '',
    body,
  ].join('\n');
}

/**
 * The notice without the letterhead, for use in an email. `aliasEmail` becomes the contact address, and then none of
 * the profile's own email addresses is mentioned.
 */
export function buildOptOutBody(
  broker: DataBroker,
  fullProfile: ProtectedProfile,
  aliasEmail?: string,
): { sender: string; body: string } {
  const profile = aliasEmail ? { ...fullProfile, emails: [] } : fullProfile;
  const identifier = primaryIdentifier(profile);
  const noun = identifier && IDENTIFIER_NOUNS[identifier.kind];
  const isNamed = identifier?.kind === 'name';
  const sender = !identifier ? '[Your full name]' : isNamed ? identifier.value : `The person with the ${noun} ${identifier.value}`;
  const details = identifyingDetails(broker, profile);
  if (identifier && !isNamed && !details.some((detail) => detail.includes(identifier.value))) {
    details.unshift(...bullets(noun![0]!.toUpperCase() + noun!.slice(1), [identifier.value]));
  }
  const state = stateOf(profile.addresses[0]);
  const stateLaw = state && STATE_LAWS[state];
  const basis = stateLaw
    ? `I make this request as a resident of ${state} under ${stateLaw}.`
    : 'I make this request under the consumer privacy law of my state of residence.';

  const body = [
    `To the Privacy Officer of ${broker.name}:`,
    '',
    `${basis} To the extent the EU or UK General Data Protection Regulation applies to your processing, I also exercise my rights to erasure (Article 17) and to object (Article 21).`,
    '',
    'I request that you:',
    '  1. Delete all personal information you hold about me, including every listing, profile and derived inference.',
    '  2. Stop selling, sharing or licensing my personal information, and stop using it for targeted advertising or profiling.',
    '  3. Direct your service providers, contractors and any third parties that received my information to delete it.',
    '  4. Keep my details on a suppression list, used only to prevent my information from being collected or published again.',
    '  5. Confirm in writing when this is done, or state the specific legal exemption you rely on for anything you keep.',
    '',
    ...(broker.exposedFields.length
      ? [`Information about me found on ${broker.domain}: ${broker.exposedFields.join(', ')}.`, '']
      : []),
    'Use the following details only to locate my records and process this request:',
    '',
    ...(isNamed || !identifier ? [`Full name: ${sender}`] : []),
    ...details,
    ...(aliasEmail ? [`Contact email for this request: ${aliasEmail}`] : []),
    '',
    ...(broker.removalTier === 'sensitive' ? [SEPARATE_VERIFICATION, ''] : []),
    `Please respond within the period the law allows, which is 45 days under most US state privacy laws and one month under the GDPR. If you need to verify my identity, contact me ${aliasEmail || profile.emails.length ? 'at the email address above' : 'through the channel this request came from'} and ask only for the minimum information necessary.`,
    '',
    'Sincerely,',
    sender,
  ].join('\n');
  return { sender, body };
}
