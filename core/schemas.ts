/** Zod schemas for every service input. The MCP server reuses their shapes for its tools. */
import { z } from 'zod';
import {
  ALIAS_CATEGORIES,
  ALIAS_STATUSES,
  BREACH_SEVERITIES,
  BREACH_STATUSES,
  BROKER_CATEGORIES,
  BROKER_PRIORITIES,
  BROKER_STATUSES,
  EMAIL_OPT_OUT_METHODS,
  EMAIL_SUBMISSION_METHODS,
  GUARD_SENSITIVITIES,
  LINK_STATUSES,
  LOOKUP_KINDS,
  MANUAL_CHECK_VERDICTS,
  OPT_OUT_METHODS,
  REGISTRY_SOURCES,
  REMOVAL_TIERS,
  RISK_LEVELS,
  SCAN_FREQUENCIES,
  SPAM_CATEGORIES,
  SPAM_KINDS,
  US_STATE_CODES,
} from '../shared/types';

export class ValidationError extends Error {
  override name = 'ValidationError';
}

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue) =>
    issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message,
  );
  throw new ValidationError(`Invalid input: ${issues.join('; ')}`);
}

const hasChange = (value: object) => Object.values(value).some((v) => v !== undefined);
const NO_CHANGE = 'Provide at least one field to change';

const line = z.string().trim().min(1).max(300);
const lines = z.array(line).max(50);
const notes = z.string().trim().max(5000);

const phone = z
  .string()
  .trim()
  .max(32)
  .refine((v) => /^[+\d\s().-]+$/.test(v) && v.replace(/\D/g, '').length >= 7, 'Not a valid phone number');

const HOSTNAME = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;

/** Accepts a URL or a bare domain and keeps the hostname. */
export const domainSchema = z
  .string()
  .trim()
  .toLowerCase()
  .transform((v) => v.replace(/^[a-z]+:\/\//, '').replace(/[/?#:].*$/, '').replace(/^www\./, ''))
  .refine((v) => HOSTNAME.test(v), 'Not a valid domain, e.g. example.com');

const US_STATES = new Set<string>(US_STATE_CODES);

export const idSchema = z.string().trim().min(1).max(100);
export const emailSchema = z.email('Not a valid email address').max(254);
/** The form in which submissions are stored, so that an address is recorded once whatever its case. */
export const submittedEmailSchema = z.string().trim().toLowerCase().pipe(emailSchema);

export const profileUpdateSchema = z
  .strictObject({
    fullName: z.string().trim().max(300).optional().describe('An empty string clears it'),
    formerNames: lines.optional(),
    dob: z
      .union([z.literal(''), z.iso.date('Use a real date as YYYY-MM-DD')])
      .optional()
      .describe('YYYY-MM-DD; an empty string clears it'),
    addresses: lines
      .optional()
      .describe('One-line addresses such as "12 Main St, Oakland, CA 94607"; the first is the current one'),
    phones: z.array(phone).max(50).optional(),
    emails: z.array(z.email()).max(50).optional(),
    relatives: lines.optional().describe('Relatives, e.g. "Dana Mercer (spouse)"'),
    employers: lines.optional().describe('Current and past employers'),
    ssnLast4: z
      .string()
      .trim()
      .regex(/^(\d{4})?$/, 'Enter only the last 4 digits')
      .optional()
      .describe('Last 4 digits of the SSN, never the full number; an empty string clears it'),
    driversLicenseState: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => v === '' || US_STATES.has(v), 'Use a two-letter US state code, e.g. CA')
      .optional()
      .describe('Two-letter US state code; an empty string clears it'),
    driversLicenseLast4: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^([A-Z0-9]{4})?$/, 'Enter only the last 4 letters or digits')
      .optional()
      .describe('Last 4 characters of the driver’s license number, never the full number; an empty string clears it'),
  })
  .refine(hasChange, NO_CHANGE);

/** What a valid value of each kind looks like. */
const LOOKUP_VALUES = { phone, email: z.email('Not a valid email address'), name: line, address: line };

export const quickLookupSchema = z
  .strictObject({
    kind: z.enum(LOOKUP_KINDS).describe('What the value is'),
    value: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .describe('The phone number, email address, full name or one-line postal address to look up'),
    saveToProfile: z
      .boolean()
      .default(false)
      .describe('Add the value to the protected profile. Refused while demo data is loaded'),
  })
  .superRefine(({ kind, value }, context) => {
    for (const { message } of LOOKUP_VALUES[kind].safeParse(value).error?.issues ?? []) {
      context.addIssue({ code: 'custom', path: ['value'], message });
    }
  });

export const brokerFilterSchema = z.strictObject({
  search: z.string().trim().max(200).optional().describe('Matches name, domain or notes'),
  status: z.union([z.enum(BROKER_STATUSES), z.array(z.enum(BROKER_STATUSES))]).optional(),
  category: z.enum(BROKER_CATEGORIES).optional(),
  riskLevel: z.enum(RISK_LEVELS).optional(),
  removalTier: z
    .enum(REMOVAL_TIERS)
    .optional()
    .describe('basic needs only public details and an email; sensitive asks for private information'),
  priority: z.enum(BROKER_PRIORITIES).optional().describe('How much the listing matters; crucial comes only from the registry'),
  linkStatus: z.enum(LINK_STATUSES).optional().describe('What the last check of the opt-out link found'),
  caDropEligible: z
    .boolean()
    .optional()
    .describe('Whether it is the kind of company that California’s Delete Act (DROP) covers'),
  pageChangedOnly: z
    .boolean()
    .optional()
    .describe('Only brokers whose opt-out page changed, where the user has not acknowledged that yet'),
});

export const optOutCheckSchema = z.strictObject({
  brokerIds: z
    .array(idSchema)
    .min(1)
    .max(5000)
    .optional()
    .describe('Check these brokers; omit to take those that were not checked for the longest time'),
  limit: z
    .number()
    .int()
    .min(1)
    .max(5000)
    .optional()
    .describe('Maximum number of brokers to check; 100 when brokerIds is omitted'),
});

export const customBrokerSchema = z.strictObject({
  name: line,
  domain: domainSchema.describe('Domain or URL of the site exposing the data'),
  category: z.enum(BROKER_CATEGORIES),
  riskLevel: z.enum(RISK_LEVELS).default('medium'),
  optOutMethod: z.enum(OPT_OUT_METHODS).default('ccpa_email'),
  exposedFields: z
    .array(line)
    .max(30)
    .optional()
    .describe('Kinds of data exposed, e.g. "Phone Number"; defaults to what is typical for the category'),
  removalTier: z
    .enum(REMOVAL_TIERS)
    .optional()
    .describe('Worked out from requiredInfoToRemove when omitted'),
  requiredInfoToRemove: z
    .array(line)
    .min(1)
    .max(30)
    .optional()
    .describe('What the site asks for before it removes a listing, e.g. "Date of Birth" or "Government ID"'),
  sharingRiskNote: z.string().trim().min(1).max(2000).optional().describe('How safe it is to share that information'),
  notes: notes.optional(),
});

export const registrySyncSchema = z.strictObject({
  source: z
    .enum(REGISTRY_SOURCES)
    .default('github')
    .describe('github downloads the current registry, or uses the bundled copy if that fails; bundled stays offline'),
  expectedFingerprint: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .optional()
    .describe('fingerprint from preview_registry_sync. The sync is refused if the registry has changed since then'),
});
export const registryPreviewSchema = registrySyncSchema.pick({ source: true });

export const safetyUpdateSchema = z
  .strictObject({
    strictDomainMatch: z
      .boolean()
      .optional()
      .describe('Refuse opt-out emails to a domain that is neither the broker’s own nor an audited privacy portal'),
    confirmedListingsOnly: z
      .boolean()
      .optional()
      .describe('Refuse removal requests and opt-out emails to brokers that are not known to list the user'),
    openHomepageFirst: z
      .boolean()
      .optional()
      .describe('Link to the broker’s home page instead of the opt-out page on record'),
    useAliasForOptOuts: z
      .boolean()
      .optional()
      .describe('Give a Cloaked alias as the contact address in opt-out letters, instead of the user’s own email'),
    optOutAliasId: z
      .union([idSchema, z.null()])
      .optional()
      .describe('Active alias to use for that, from list_aliases; null uses the first active one'),
    previewRegistryDiff: z.boolean().optional().describe('Show what a registry sync would change before it is applied'),
    autoFillOnGuidedLoad: z
      .boolean()
      .optional()
      .describe('Fill empty basic fields (never SSN or date of birth) when a trusted opt-out page loads in the guided browser'),
  })
  .refine(hasChange, NO_CHANGE);

export const brokerUpdateSchema = z
  .strictObject({
    status: z.enum(BROKER_STATUSES).optional(),
    notes: notes.optional().describe('Replaces the current note; an empty string clears it'),
  })
  .refine(hasChange, NO_CHANGE);

export const requestRemovalSchema = z.strictObject({
  confirmSensitiveSharing: z
    .boolean()
    .default(false)
    .describe(
      'Set to true only after the user has seen what a sensitive broker asks for and its sharingRiskNote, and has explicitly agreed to share it',
    ),
});

export const emailDraftSchema = z.strictObject({ allowCrossDomain: z.boolean().default(false) });
export const emailSendSchema = requestRemovalSchema.extend(emailDraftSchema.shape);

export const skipBrokerSchema = z.strictObject({
  reason: z.string().trim().max(1000).optional().describe('Why the user decided not to share'),
});

export const bulkRemovalSchema = z.strictObject({
  brokerIds: z.array(idSchema).min(1).max(5000).optional().describe('Restrict to these broker ids'),
  category: z.enum(BROKER_CATEGORIES).optional(),
  riskLevel: z.enum(RISK_LEVELS).optional(),
  includeSensitive: z
    .boolean()
    .default(false)
    .describe(
      'Also request removal from sensitive brokers. Set to true only after the user has seen what each one asks for and has explicitly agreed',
    ),
});

export const verificationSchema = z.strictObject({
  confirmationCode: z.string().trim().min(1).max(100).optional(),
  note: z.string().trim().min(1).max(1000).optional(),
});

export const manualCheckSchema = z.strictObject({
  verdict: z
    .enum(MANUAL_CHECK_VERDICTS)
    .describe(
      'exposed: the user saw their listing; clear: they searched and found none; in_progress: they submitted an opt-out; removed: a listing is gone; skipped: they decided to leave it; defunct: the site is gone, parked or for sale',
    ),
  note: z.string().trim().min(1).max(1000).optional().describe('What the user saw, in their words'),
  matchedFields: z
    .array(line)
    .max(30)
    .optional()
    .describe('Kinds of data the user saw on the listing, e.g. "Phone Number"'),
  matchedPreview: z
    // Room for every email, phone or address that a profile can hold.
    .record(line, z.string().trim().min(1).max(16_000))
    .refine((preview) => Object.keys(preview).length <= 30, 'At most 30 fields')
    .optional()
    .describe(
      'Exactly what the user saw for each kind of data, e.g. {"Email Address": "old@example.com"}; join several values with " · "',
    ),
  keepStatus: z
    .boolean()
    .optional()
    .describe('With the verdict exposed: only update the details of a listing on record, without ending a pending removal request'),
  email: submittedEmailSchema
    .optional()
    .describe('With the verdict in_progress: the email address the user submitted, which is recorded as a submission'),
});

export const emailSubmissionSchema = z.strictObject({
  email: submittedEmailSchema.describe('The email address that was submitted to the broker'),
  method: z
    .enum(EMAIL_SUBMISSION_METHODS)
    .default('guided_form')
    .describe('guided_form: in the broker’s opt-out form; mailto or smtp: by email; manual: in another way, or not known'),
});

export const emailOptOutSentSchema = z.strictObject({
  toEmail: emailSchema,
  method: z.enum(EMAIL_OPT_OUT_METHODS),
  messageId: z.string().trim().min(1).max(1000).optional(),
  submittedEmail: submittedEmailSchema.optional(),
});

/** Has no `password`: the service stores one only after the app has encrypted it. */
export const smtpSettingsSchema = z
  .strictObject({
    enabled: z.boolean().optional(),
    host: z
      .string()
      .trim()
      .max(253)
      .regex(/^[a-z0-9.:-]*$/i, 'Not a valid server name')
      .optional(),
    port: z.number().int().min(1).max(65_535).optional(),
    secure: z.boolean().optional(),
    username: z.string().trim().max(300).optional(),
    fromEmail: z.union([z.literal(''), emailSchema]).optional(),
  });

export const simulateResponsesSchema = z.strictObject({
  count: z.number().int().min(1).max(100).default(5).describe('Maximum number of pending requests to advance'),
});

export const monitoringUpdateSchema = z
  .strictObject({
    autoRescanEnabled: z.boolean().optional(),
    frequency: z.enum(SCAN_FREQUENCIES).optional(),
    autoSubmitRemovals: z
      .boolean()
      .optional()
      .describe('Queue removals automatically for new exposures and relistings on basic brokers; never on sensitive ones'),
    desktopNotifications: z.boolean().optional(),
    relistAlerts: z.boolean().optional(),
  })
  .refine(hasChange, NO_CHANGE);

export const aliasFilterSchema = z.strictObject({
  search: z.string().trim().max(200).optional().describe('Matches label, website, email or username'),
  status: z.enum(ALIAS_STATUSES).optional(),
  category: z.enum(ALIAS_CATEGORIES).optional(),
});

const username = z.string().trim().min(3).max(64);
const password = z.string().min(8).max(256);

export const createAliasSchema = z.strictObject({
  label: line.describe('What the alias is for, e.g. "Amazon"'),
  category: z.enum(ALIAS_CATEGORIES).default('other'),
  website: domainSchema.optional(),
  forwardEmail: z.boolean().default(true),
  forwardSms: z.boolean().default(true),
  notes: notes.optional(),
  email: z.email().optional().describe('Generated when omitted'),
  phone: phone.optional().describe('Generated when omitted'),
  username: username.optional().describe('Generated when omitted'),
  password: password.optional().describe('Generated when omitted'),
});

export const updateAliasSchema = z
  .strictObject({
    label: line.optional(),
    category: z.enum(ALIAS_CATEGORIES).optional(),
    website: z.union([z.literal(''), domainSchema]).optional().describe('An empty string clears it'),
    status: z
      .enum(ALIAS_STATUSES)
      .optional()
      .describe('muted pauses forwarding; burned retires the alias'),
    forwardEmail: z.boolean().optional(),
    forwardSms: z.boolean().optional(),
    notes: notes.optional(),
    username: username.optional(),
    password: password.optional(),
    regeneratePassword: z.boolean().optional().describe('Replace the password with a generated one'),
  })
  .refine(hasChange, NO_CHANGE)
  .refine((v) => !(v.password && v.regeneratePassword), 'Use either password or regeneratePassword');

export const breachFilterSchema = z.strictObject({
  status: z.enum(BREACH_STATUSES).optional(),
  severity: z.enum(BREACH_SEVERITIES).optional(),
});

export const breachUpdateSchema = z
  .strictObject({
    checklistItemId: idSchema.optional().describe('Checklist item to toggle'),
    completed: z.boolean().optional().describe('New state of the checklist item (default true)'),
    status: z
      .enum(BREACH_STATUSES)
      .optional()
      .describe('resolved completes every checklist item; unresolved resets them'),
  })
  .refine(
    (v) => (v.checklistItemId === undefined) !== (v.status === undefined),
    'Provide either checklistItemId or status',
  );

export const callGuardUpdateSchema = z
  .strictObject({
    callScreeningEnabled: z.boolean().optional(),
    textFilterEnabled: z.boolean().optional(),
    blockNeighborSpoofing: z.boolean().optional(),
    screenUnknownCallers: z.boolean().optional(),
    blockPhishingLinks: z.boolean().optional(),
    sensitivity: z.enum(GUARD_SENSITIVITIES).optional(),
    screeningGreeting: z.string().trim().min(1).max(500).optional(),
  })
  .refine(hasChange, NO_CHANGE);

export const numberRuleSchema = z.strictObject({
  pattern: z
    .string()
    .trim()
    .max(32)
    .refine(
      (v) => /^[+\d\s().*-]+$/.test(v) && v.replace(/\D/g, '').length >= 3,
      'Use a phone number, or at least 3 digits with * as a wildcard, e.g. +1 888 555 *',
    )
    .describe('Phone number, or a pattern with * wildcards such as "+1 888 555 *"'),
  type: z.enum(['block', 'allow']),
  label: line.optional(),
});

export const simulateSpamSchema = z.strictObject({
  kind: z.enum(SPAM_KINDS).optional(),
  category: z.enum(SPAM_CATEGORIES).optional(),
  fromNumber: phone.optional(),
  content: z.string().trim().min(1).max(1000).optional().describe('SMS body or call transcript'),
});

export const reportFormatSchema = z.enum(['json', 'html']);
