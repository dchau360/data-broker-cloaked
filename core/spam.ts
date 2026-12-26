import type {
  CallGuardSettings,
  GuardSensitivity,
  NumberRule,
  SpamAction,
  SpamCategory,
  SpamKind,
} from '../shared/types';

export interface SpamTemplate {
  kind: SpamKind;
  category: SpamCategory;
  fromNumber: string;
  callerLabel: string;
  content: string;
}

export const SPAM_TEMPLATES: SpamTemplate[] = [
  { kind: 'call', category: 'robocall', fromNumber: '+1 (888) 555-0142', callerLabel: 'Auto Warranty Center', content: 'We have been trying to reach you about your vehicle’s extended warranty.' },
  { kind: 'call', category: 'scam', fromNumber: '+1 (202) 555-0118', callerLabel: 'Tax Agency Impersonator', content: 'This is your final notice. A warrant will be issued unless you call back immediately.' },
  { kind: 'call', category: 'spoofed', fromNumber: '+1 (415) 555-0163', callerLabel: 'Local Number', content: 'Caller hung up after the screening greeting. The number matches your area code and prefix.' },
  { kind: 'call', category: 'telemarketing', fromNumber: '+1 (866) 555-0177', callerLabel: 'Solar Savings Offer', content: 'Homeowners in your area qualify for a no-cost solar installation.' },
  { kind: 'call', category: 'political', fromNumber: '+1 (916) 555-0109', callerLabel: 'Campaign Survey', content: 'We are conducting a short survey about the upcoming election.' },
  { kind: 'call', category: 'phishing', fromNumber: '+1 (800) 555-0155', callerLabel: 'Bank Fraud Impersonator', content: 'We detected a suspicious charge. Please confirm your card number and PIN.' },
  { kind: 'call', category: 'legitimate', fromNumber: '+1 (510) 555-0126', callerLabel: 'Oakland Family Dental', content: 'Hi, calling to confirm your cleaning appointment on Thursday at 10.' },
  { kind: 'sms', category: 'phishing', fromNumber: '+1 (929) 555-0131', callerLabel: 'Parcel Delivery Impersonator', content: 'Your package is on hold. Confirm your address: https://parcel-verify.example/a91' },
  { kind: 'sms', category: 'scam', fromNumber: '+1 (332) 555-0184', callerLabel: 'Job Offer Scam', content: 'Earn $450 a day working from home! Reply YES to talk to our hiring manager.' },
  { kind: 'sms', category: 'phishing', fromNumber: '+1 (647) 555-0190', callerLabel: 'Toll Payment Impersonator', content: 'You have an unpaid toll of $6.99. Avoid late fees: https://toll-pay.example/x7' },
  { kind: 'sms', category: 'telemarketing', fromNumber: '+1 (855) 555-0112', callerLabel: 'Flash Deals', content: 'FLASH SALE: 70% off everything this weekend only. Reply STOP to opt out.' },
  { kind: 'sms', category: 'legitimate', fromNumber: '+1 (510) 555-0148', callerLabel: 'City Library', content: 'The book you reserved is ready for pickup until Saturday.' },
];

export const RISK_SCORES: Record<SpamCategory, number> = {
  phishing: 96,
  scam: 92,
  robocall: 84,
  spoofed: 72,
  telemarketing: 62,
  political: 45,
  legitimate: 5,
};

const BLOCK_THRESHOLDS: Record<GuardSensitivity, number> = { relaxed: 80, balanced: 60, strict: 40 };

/** Digits (and wildcards) only, without the US country code, so differently formatted numbers match. */
export function normalizeNumber(value: string): string {
  const digits = value.replace(/[^\d*]/g, '');
  // US area codes never start with 1, so a leading 1 is the country code unless another one was given.
  const isForeign = /^\s*\+(?!1)/.test(value);
  return isForeign ? digits : digits.replace(/^1/, '');
}

export function matchesPattern(pattern: string, number: string): boolean {
  const regex = normalizeNumber(pattern).replaceAll('*', '\\d*');
  return new RegExp(`^${regex}$`).test(normalizeNumber(number));
}

export interface IncomingContact {
  kind: SpamKind;
  category: SpamCategory;
  fromNumber: string;
  riskScore: number;
  content: string;
}

export interface Verdict {
  action: SpamAction;
  reason: string;
  rule?: NumberRule;
}

/** Number rules win over settings, and allow rules win over block rules. */
export function evaluateContact(
  contact: IncomingContact,
  settings: CallGuardSettings,
  rules: NumberRule[],
): Verdict {
  const matches = rules.filter((r) => matchesPattern(r.pattern, contact.fromNumber));
  const rule = matches.find((r) => r.type === 'allow') ?? matches[0];
  if (rule) {
    return {
      action: rule.type === 'allow' ? 'allowed' : 'blocked',
      reason: `Matched ${rule.type} rule “${rule.label}”`,
      rule,
    };
  }

  const isCall = contact.kind === 'call';
  if (!(isCall ? settings.callScreeningEnabled : settings.textFilterEnabled)) {
    return { action: 'allowed', reason: `${isCall ? 'Call screening' : 'Text filter'} is turned off` };
  }
  if (isCall && settings.blockNeighborSpoofing && contact.category === 'spoofed') {
    return { action: 'blocked', reason: 'Neighbor spoofing detected' };
  }
  if (
    !isCall &&
    settings.blockPhishingLinks &&
    contact.category !== 'legitimate' &&
    /https?:\/\//i.test(contact.content)
  ) {
    return { action: 'blocked', reason: 'Contains a suspicious link' };
  }
  if (contact.riskScore >= BLOCK_THRESHOLDS[settings.sensitivity]) {
    return {
      action: 'blocked',
      reason: `Risk score ${contact.riskScore} is over the ${settings.sensitivity} threshold`,
    };
  }
  if (isCall && settings.screenUnknownCallers) {
    return { action: 'screened', reason: 'Unknown caller answered by the screening greeting' };
  }
  return {
    action: 'allowed',
    reason: `Risk score ${contact.riskScore} is under the ${settings.sensitivity} threshold`,
  };
}
