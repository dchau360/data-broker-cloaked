/** Opt-out requests by email: as a draft for the user's mail app, or sent through their own mail server. */
import { createTransport } from 'nodemailer';
import type { DataBroker, EmailOptOutPayload, ProtectedProfile, SmtpSettings } from '../shared/types';
import { OPT_OUT_SUBJECT, buildOptOutBody } from './letter';
import { ValidationError, emailSchema, parse } from './schemas';

/** Settings with the decrypted password. Keep it in memory only. */
export type SmtpConfig = Omit<SmtpSettings, 'enabled' | 'hasPassword'> & { password: string };

/**
 * Addresses the erasure notice to `overrideTo`, or to the broker's known privacy address. `aliasEmail` takes the place
 * of the profile's own email addresses.
 */
export function buildEmailOptOutPayload(
  broker: DataBroker,
  profile: ProtectedProfile,
  now: Date,
  overrideTo?: string,
  aliasEmail?: string,
): EmailOptOutPayload {
  const address = overrideTo?.trim() || broker.privacyEmail;
  if (!address) {
    throw new ValidationError(
      `No privacy email address is known for ${broker.name}. Enter the one from its privacy policy.`,
    );
  }
  const to = parse(emailSchema, address);
  const body = `Date: ${now.toISOString().slice(0, 10)}\n\n${buildOptOutBody(broker, profile, aliasEmail).body}`;
  const recipient = encodeURIComponent(to).replace('%40', '@');
  return {
    to,
    subject: OPT_OUT_SUBJECT,
    body,
    optOutReplyEmail: aliasEmail ?? profile.emails[0],
    usingAliasEmail: aliasEmail !== undefined,
    mailtoUrl: `mailto:${recipient}?subject=${encodeURIComponent(OPT_OUT_SUBJECT)}&body=${encodeURIComponent(body)}`,
  };
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1']);
const TIMEOUT_MS = 15_000;

const connect = ({ host, port, secure, username, password }: SmtpConfig) =>
  createTransport({
    host,
    port,
    secure,
    // Never send the password or the letter in the clear, except to a mail server on this computer.
    requireTLS: !secure && !LOOPBACK.has(host),
    auth: username ? { user: username, pass: password } : undefined,
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS,
  });

export async function sendOptOutEmailSmtp(
  smtpConfig: SmtpConfig,
  { to, subject, body, optOutReplyEmail, usingAliasEmail }: Omit<EmailOptOutPayload, 'mailtoUrl'>,
): Promise<{ messageId: string }> {
  const { messageId } = await connect(smtpConfig).sendMail({
    from: smtpConfig.fromEmail,
    // Without an alias, replies go to the sender.
    replyTo: usingAliasEmail ? optOutReplyEmail : undefined,
    to,
    subject,
    text: body,
  });
  return { messageId };
}

/** Connects and signs in without sending anything. */
export async function verifySmtp(smtpConfig: SmtpConfig): Promise<void> {
  await connect(smtpConfig).verify();
}
