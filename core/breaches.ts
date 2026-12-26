import type { DarkWebBreach } from '../shared/types';

export type BreachTemplate = Omit<DarkWebBreach, 'discoveredAt' | 'exposedIdentifier' | 'status' | 'checklist'> & {
  steps: string[];
};

const PASSWORD_STEPS = (site: string) => [
  `Change your ${site} password`,
  'Change the password anywhere you reused it',
  `Turn on two-factor authentication for ${site}`,
];
const IDENTITY_STEPS = [
  'Freeze your credit at Equifax, Experian and TransUnion',
  'Request your free credit reports and check for unknown accounts',
  'Set up an IRS Identity Protection PIN',
  'Place a fraud alert with one credit bureau',
];
const CONTACT_STEPS = (site: string) => [
  `Replace the exposed email on ${site} with a cloaked alias`,
  'Watch for targeted phishing that mentions this account',
  `Review the privacy settings of your ${site} profile`,
];

/** Publicly reported breaches seeded into a new database. */
export const SEED_BREACHES: BreachTemplate[] = [
  {
    id: 'brc_national-public-data', sourceName: 'National Public Data', domain: 'nationalpublicdata.com', breachDate: '2024-04-08', severity: 'critical',
    exposedDataTypes: ['Social Security numbers', 'Full names', 'Address history', 'Phone numbers'],
    description: 'A background-check data aggregator lost billions of records, including Social Security numbers and address history, which were later posted publicly.',
    steps: IDENTITY_STEPS,
  },
  {
    id: 'brc_att', sourceName: 'AT&T Customer Data', domain: 'att.com', breachDate: '2021-08-20', severity: 'critical',
    exposedDataTypes: ['Social Security numbers', 'Dates of birth', 'Phone numbers', 'Account passcodes'],
    description: 'Records of about 73 million current and former customers were published in March 2024, including encrypted account passcodes.',
    steps: ['Reset your AT&T account passcode', 'Add number-transfer (SIM swap) protection', ...IDENTITY_STEPS.slice(0, 2)],
  },
  {
    id: 'brc_ticketmaster', sourceName: 'Ticketmaster', domain: 'ticketmaster.com', breachDate: '2024-05-20', severity: 'high',
    exposedDataTypes: ['Email addresses', 'Phone numbers', 'Physical addresses', 'Partial card numbers'],
    description: 'Customer data was taken from a third-party cloud database and offered for sale.',
    steps: ['Check card statements for unknown charges', ...PASSWORD_STEPS('Ticketmaster')],
  },
  {
    id: 'brc_myfitnesspal', sourceName: 'MyFitnessPal', domain: 'myfitnesspal.com', breachDate: '2018-02-01', severity: 'high',
    exposedDataTypes: ['Email addresses', 'Usernames', 'Password hashes'],
    description: 'About 144 million accounts were exposed, including password hashes, and were later sold with other breached data.',
    steps: PASSWORD_STEPS('MyFitnessPal'),
  },
  {
    id: 'brc_canva', sourceName: 'Canva', domain: 'canva.com', breachDate: '2019-05-24', severity: 'medium',
    exposedDataTypes: ['Email addresses', 'Names', 'Usernames', 'Password hashes'],
    description: 'About 137 million accounts were affected. Passwords were stored as bcrypt hashes.',
    steps: PASSWORD_STEPS('Canva'),
  },
  {
    id: 'brc_linkedin', sourceName: 'LinkedIn Scraped Data', domain: 'linkedin.com', breachDate: '2021-04-08', severity: 'medium',
    exposedDataTypes: ['Email addresses', 'Job titles', 'Employers', 'Social profiles'],
    description: 'Publicly visible profile data was scraped at scale and offered for sale. No passwords were included.',
    steps: CONTACT_STEPS('LinkedIn'),
  },
];

/** Publicly reported breaches that a simulated dark web scan can turn up. */
export const DISCOVERABLE_BREACHES: BreachTemplate[] = [
  {
    id: 'brc_dropbox', sourceName: 'Dropbox', domain: 'dropbox.com', breachDate: '2012-07-01', severity: 'high',
    exposedDataTypes: ['Email addresses', 'Password hashes'],
    description: 'About 68 million account credentials taken in 2012 were circulated in 2016.',
    steps: PASSWORD_STEPS('Dropbox'),
  },
  {
    id: 'brc_adobe', sourceName: 'Adobe', domain: 'adobe.com', breachDate: '2013-10-04', severity: 'high',
    exposedDataTypes: ['Email addresses', 'Usernames', 'Encrypted passwords', 'Password hints'],
    description: 'About 153 million accounts were exposed, with weakly encrypted passwords and plain-text hints.',
    steps: PASSWORD_STEPS('Adobe'),
  },
  {
    id: 'brc_zynga', sourceName: 'Zynga', domain: 'zynga.com', breachDate: '2019-09-01', severity: 'medium',
    exposedDataTypes: ['Email addresses', 'Usernames', 'Phone numbers', 'Password hashes'],
    description: 'About 173 million accounts of the game publisher were exposed.',
    steps: PASSWORD_STEPS('Zynga'),
  },
  {
    id: 'brc_wattpad', sourceName: 'Wattpad', domain: 'wattpad.com', breachDate: '2020-06-29', severity: 'medium',
    exposedDataTypes: ['Email addresses', 'Usernames', 'Dates of birth', 'Password hashes'],
    description: 'About 268 million accounts were exposed and later shared on public forums.',
    steps: PASSWORD_STEPS('Wattpad'),
  },
  {
    id: 'brc_twitter', sourceName: 'Twitter Scraped Data', domain: 'x.com', breachDate: '2021-01-01', severity: 'medium',
    exposedDataTypes: ['Email addresses', 'Usernames', 'Names'],
    description: 'An API flaw let attackers link email addresses to more than 200 million accounts. The data was published in January 2023.',
    steps: CONTACT_STEPS('X'),
  },
];

export function breachFromTemplate(
  { steps, ...template }: BreachTemplate,
  exposedIdentifier: string,
  discoveredAt: string,
  completedSteps = 0,
): DarkWebBreach {
  const checklist = steps.map((label, i) => ({ id: `step-${i + 1}`, label, completed: i < completedSteps }));
  return { ...template, exposedIdentifier, discoveredAt, checklist, status: checklistStatus(checklist) };
}

export function checklistStatus(checklist: DarkWebBreach['checklist']): DarkWebBreach['status'] {
  const done = checklist.filter((item) => item.completed).length;
  if (done === 0) return 'unresolved';
  return done === checklist.length ? 'resolved' : 'in_remediation';
}
