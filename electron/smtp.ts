/** Sends opt-out emails through the user's own mail server. The password is stored only in encrypted form. */
import { safeStorage } from 'electron';
import { type SmtpConfig, sendOptOutEmailSmtp, verifySmtp } from '../core/email';
import type { CloakedService } from '../core/service';
import type { EmailOptOutSendResult, SmtpSettings, SmtpSettingsUpdate } from '../shared/types';

/** On Linux without a keyring, Electron falls back to a fixed key, which protects nothing. */
const canEncrypt = () =>
  safeStorage.isEncryptionAvailable() &&
  !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text');

export function saveSmtpSettings(service: CloakedService, input: unknown): SmtpSettings {
  const { password, ...settings } = (input ?? {}) as SmtpSettingsUpdate;
  if (password === undefined || password === '') return service.saveSmtpSettings(settings, password);
  if (typeof password !== 'string') throw new Error('The password must be text');
  if (!canEncrypt()) throw new Error('The password was not saved: this system offers no secure storage for it.');
  return service.saveSmtpSettings(settings, safeStorage.encryptString(password).toString('base64'));
}

function smtpConfig(service: CloakedService): SmtpConfig {
  const { host, port, secure, username, fromEmail } = service.getSmtpSettings();
  if (!host) throw new Error('Enter your mail server in Settings first.');
  const encrypted = service.getEncryptedSmtpPassword();
  let password = '';
  try {
    if (encrypted) password = safeStorage.decryptString(Buffer.from(encrypted, 'base64'));
  } catch {
    throw new Error('The saved mail password cannot be read on this computer. Enter it again in Settings.');
  }
  return { host, port, secure, username, fromEmail, password };
}

export async function testSmtpConnection(service: CloakedService): Promise<{ ok: true }> {
  await verifySmtp(smtpConfig(service));
  return { ok: true };
}

export async function sendEmailOptOutSmtp(
  service: CloakedService,
  ...args: Parameters<CloakedService['prepareSmtpOptOut']>
): Promise<EmailOptOutSendResult> {
  const [brokerId] = args;
  const payload = service.prepareSmtpOptOut(...args);
  const { messageId } = await sendOptOutEmailSmtp(smtpConfig(service), payload);
  // The alias in the letter, even if the safety options have changed since.
  const alias = payload.usingAliasEmail ? payload.optOutReplyEmail : undefined;
  return { broker: service.markEmailOptOutSent(brokerId, payload.to, 'smtp', messageId, alias), messageId };
}
