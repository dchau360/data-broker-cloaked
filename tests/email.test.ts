import { type AddressInfo, createServer } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { sendOptOutEmailSmtp, verifySmtp } from '../core/email';
import { ValidationError } from '../core/schemas';
import { CloakedService, ConflictError } from '../core/service';
import { fakeSites } from './fixtures/fake-sites';

let service: CloakedService;
beforeEach(() => {
  service = new CloakedService({ dbPath: ':memory:', fetchImpl: fakeSites().fetchImpl });
  service.updateProfile({ fullName: 'Sam & Söhne Rivera', emails: ['sam@example.com'], dob: '1990-02-03', ssnLast4: '7391' });
});
afterEach(() => service.close());

const SMTP = { enabled: true, host: 'smtp.example.com', port: 465, secure: true, username: 'sam', fromEmail: 'sam@example.com' };

describe('opt-out email', () => {
  it('goes to the known address, and encodes the whole letter in the link', () => {
    const { to, subject, body, mailtoUrl } = service.getEmailOptOutPayload('brk_acxiom');
    expect(to).toBe('privacy@acxiom.com');
    expect(body).toContain('Full name: Sam & Söhne Rivera');
    expect(body).not.toMatch(/7391|1990-02-03|undefined/);
    const url = new URL(mailtoUrl);
    expect(url.protocol).toBe('mailto:');
    expect(decodeURIComponent(url.pathname)).toBe(to);
    expect(url.searchParams.get('subject')).toBe(subject);
    expect(url.searchParams.get('body')).toBe(body);
    expect([...url.searchParams.keys()]).toEqual(['subject', 'body']);
  });

  it('takes another address, but no invalid one or extra recipients', () => {
    expect(service.getEmailOptOutPayload('brk_acxiom', 'dpo@example.org').to).toBe('dpo@example.org');
    expect(() => service.getEmailOptOutPayload('brk_radaris')).toThrow(/No privacy email address is known/);
    for (const address of ['nobody', 'a@example.org?bcc=b@example.org', 'a@example.org,b@example.org', 'a@example.org\r\nBcc: b@example.org']) {
      expect(() => service.getEmailOptOutPayload('brk_radaris', address), address).toThrow(ValidationError);
    }
  });

  it('is recorded once sent, without claiming that anything was found', () => {
    const sent = service.markEmailOptOutSent('brk_acxiom', 'privacy@acxiom.com', 'smtp', '<1@example.com>');
    expect(sent).toMatchObject({ status: 'in_progress', exposedFields: [] });
    expect(sent.requestSentAt).toBeDefined();
    expect(sent.estimatedCompletionAt).toBeDefined();
    const [event] = service.getBrokerDetail('brk_acxiom').events;
    expect(event).toMatchObject({ eventType: 'email_sent' });
    expect(event!.description).toMatch(/privacy@acxiom\.com.*<1@example\.com>/);
    expect(service.getOverview().removalTrend.daily.at(-1)!.requested).toBe(1);
  });
});

describe('mail server settings', () => {
  it('never take or return a password in plain text', () => {
    expect(() => service.saveSmtpSettings({ ...SMTP, password: 'hunter2' } as typeof SMTP)).toThrow(ValidationError);
    const saved = service.saveSmtpSettings(SMTP, 'ZW5jcnlwdGVk');
    expect(saved).toEqual({ ...SMTP, hasPassword: true });
    expect(service.getEncryptedSmtpPassword()).toBe('ZW5jcnlwdGVk');
    // Kept until it is replaced or removed.
    expect(service.saveSmtpSettings({ port: 587 })).toMatchObject({ port: 587, hasPassword: true });
    expect(service.saveSmtpSettings({}, '')).toMatchObject({ hasPassword: false });
  });

  it('need a server and a sender before they can be turned on', () => {
    expect(() => service.saveSmtpSettings({ enabled: true })).toThrow(ValidationError);
    expect(() => service.saveSmtpSettings({ host: 'bad host' })).toThrow(ValidationError);
    expect(() => service.saveSmtpSettings({ port: 0 })).toThrow(ValidationError);
  });
});

describe('sending from the app', () => {
  it('needs settings, consent for sensitive brokers and a real profile', () => {
    for (const id of ['brk_acxiom', 'brk_lexisnexis']) service.recordManualCheck(id, { verdict: 'exposed' });
    expect(() => service.prepareSmtpOptOut('brk_acxiom')).toThrow(/Sending from the app is off/);
    service.saveSmtpSettings(SMTP);
    expect(service.prepareSmtpOptOut('brk_acxiom').to).toBe('privacy@acxiom.com');
    expect(() => service.prepareSmtpOptOut('brk_lexisnexis')).toThrow(/requires private info/);
    expect(service.prepareSmtpOptOut('brk_lexisnexis', undefined, { confirmSensitiveSharing: true }).to).toBe(
      'privacy@lexisnexis.com',
    );
    service.loadDemoData();
    expect(() => service.prepareSmtpOptOut('brk_acxiom')).toThrow(ConflictError);
  });

  it('delivers the message to the mail server', async () => {
    const received: string[] = [];
    const server = createServer((socket) => {
      let inData = false;
      socket.write('220 test ESMTP\r\n');
      socket.on('data', (chunk) => {
        for (const line of chunk.toString().split('\r\n').filter(Boolean)) {
          received.push(line);
          if (inData && line !== '.') continue;
          inData = line === 'DATA';
          socket.write(inData ? '354 go on\r\n' : '250 OK\r\n');
          if (line === 'QUIT') socket.end();
        }
      });
      socket.on('error', () => {});
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const config = { host: '127.0.0.1', port, secure: false, username: '', password: '', fromEmail: 'sam@example.com' };
    try {
      const { messageId } = await sendOptOutEmailSmtp(config, service.getEmailOptOutPayload('brk_acxiom'));
      expect(messageId).toMatch(/^<.+@example\.com>$/);
      expect(received).toEqual(expect.arrayContaining(['MAIL FROM:<sam@example.com>', 'RCPT TO:<privacy@acxiom.com>', 'DATA']));
      expect(received.some((line) => line.startsWith('Subject: Request to delete'))).toBe(true);
      expect(received.some((line) => line.startsWith('Reply-To:'))).toBe(false);

      const { email } = service.createAlias({ label: 'Opt-outs', email: 'optouts@alias.example' });
      service.updateSafetySettings({ useAliasForOptOuts: true });
      await sendOptOutEmailSmtp(config, service.getEmailOptOutPayload('brk_acxiom'));
      expect(received).toContain(`Reply-To: ${email}`);
      await verifySmtp(config);
    } finally {
      server.close();
    }
    await expect(verifySmtp(config)).rejects.toThrow();
  });
});
