import { CircleAlert, CircleCheck, LockKeyhole, PlugZap } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import type { SmtpSettings } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api, errorMessage } from '../../lib/api';
import { cx } from '../../lib/cx';
import { useDraft } from '../../lib/hooks';
import { Button } from '../ui/Button';
import { Card, CardHeader } from '../ui/Card';
import { Field, Input } from '../ui/Fields';
import { ToggleSwitch } from '../ui/ToggleSwitch';

/** The id to pass to `navigate('settings', { entityId })`. */
export const SMTP_CARD_ID = 'smtp-settings';

const SAVE_KEY = 'smtp-save';
const TEST_KEY = 'smtp-test';
const STARTTLS_PORT = 587;
const TLS_PORT = 465;

type Feedback = { ok: boolean; text: string };

/** The mail server used by "Send Directly via SMTP" in a broker's details. */
export function SmtpSettingsCard({ settings }: { settings: SmtpSettings }) {
  const { isBusy, runAction } = useApp();
  const draft = useDraft(settings);
  const [password, setPassword] = useState('');
  const [feedback, setFeedback] = useState<Feedback>();
  const { enabled, host, port, secure, username, fromEmail, hasPassword } = draft.values;
  const isDirty = draft.isDirty || password !== '';
  const isSaving = isBusy(SAVE_KEY);
  const isTesting = isBusy(TEST_KEY);

  const edit = (update: Partial<SmtpSettings>) => {
    setFeedback(undefined);
    draft.edit(update);
  };
  /** Follows the usual port for the kind of connection, unless another one was entered. */
  const setSecure = (next: boolean) =>
    edit({ secure: next, ...(port === (next ? STARTTLS_PORT : TLS_PORT) && { port: next ? TLS_PORT : STARTTLS_PORT }) });

  /** Shows the outcome beside the buttons, where the user is looking, rather than as a toast. */
  const report = (key: string, action: () => Promise<string>) =>
    runAction(key, async () => {
      setFeedback(undefined);
      try {
        setFeedback({ ok: true, text: await action() });
      } catch (error) {
        setFeedback({ ok: false, text: errorMessage(error) });
      }
    });

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!isDirty) return;
    void report(SAVE_KEY, async () => {
      const { hasPassword: _, ...changes } = draft.changes;
      const saved = await api.saveSmtpSettings({ ...changes, ...(password && { password }) });
      draft.commit(saved);
      setPassword('');
      return saved.enabled ? 'Saved. Direct sending is on.' : 'Saved. Direct sending is off.';
    });
  };
  const clearPassword = () =>
    void report(SAVE_KEY, async () => {
      await api.saveSmtpSettings({ password: '' });
      return 'The saved password was removed.';
    });
  const test = () =>
    void report(TEST_KEY, async () => {
      await api.testSmtpConnection();
      return `Signed in to ${settings.host}. No email was sent.`;
    });

  return (
    <div id={SMTP_CARD_ID}>
      <Card>
        <CardHeader
          title="Direct Email Delivery (SMTP)"
          subtitle="Send opt-out requests from your own email account without leaving the app"
          action={
            <label className="flex shrink-0 items-center gap-2.5 text-xs font-medium text-muted">
              Enable Direct SMTP
              <ToggleSwitch label="Enable Direct SMTP" checked={enabled} onChange={(next) => edit({ enabled: next })} />
            </label>
          }
        />
        <form onSubmit={save} noValidate>
          <div className="grid grid-cols-2 gap-x-4 gap-y-3.5 lg:grid-cols-[2fr_1fr_1fr]">
            <div className="col-span-2 lg:col-span-1">
              <Field label="SMTP host">
                <Input
                  value={host}
                  onChange={(event) => edit({ host: event.target.value })}
                  placeholder="smtp.gmail.com or smtp.mail.me.com"
                  autoComplete="off"
                  spellCheck={false}
                />
              </Field>
            </div>
            <Field label="Port">
              <Input
                inputMode="numeric"
                value={port || ''}
                onChange={(event) => edit({ port: Number(event.target.value.replace(/\D/g, '').slice(0, 5)) })}
                placeholder={String(STARTTLS_PORT)}
              />
            </Field>
            <div>
              <span className="mb-1.5 block text-xs font-medium text-muted">Use SSL/TLS</span>
              <div className="flex h-8.5 items-center gap-2.5">
                <ToggleSwitch label="Use SSL/TLS" checked={secure} onChange={setSecure} />
                <span className="text-[11px] text-faint">{secure ? 'From the start' : 'Upgrades with STARTTLS'}</span>
              </div>
            </div>
          </div>
          <div className="mt-3.5 grid grid-cols-2 gap-x-4 gap-y-3.5 lg:grid-cols-[1fr_1fr_1.4fr]">
            <Field label="Username">
              <Input
                value={username}
                onChange={(event) => edit({ username: event.target.value })}
                placeholder="you@example.com"
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
            <Field label="From email">
              <Input
                type="email"
                value={fromEmail}
                onChange={(event) => edit({ fromEmail: event.target.value })}
                placeholder="you@example.com"
                autoComplete="off"
              />
            </Field>
            <div className="col-span-2 lg:col-span-1">
              <Field label="Password">
                <Input
                  type="password"
                  value={password}
                  onChange={(event) => {
                    setFeedback(undefined);
                    setPassword(event.target.value);
                  }}
                  placeholder={hasPassword ? '•••••••• (stored in macOS Keychain)' : 'App-specific password'}
                  autoComplete="new-password"
                />
              </Field>
              <div className="mt-1 flex items-baseline justify-between gap-3 text-[11px] text-faint">
                <span>{hasPassword ? 'Leave blank to keep it.' : 'Gmail and iCloud need an app-specific one.'}</span>
                {hasPassword && (
                  <button type="button" disabled={isSaving} onClick={clearPassword} className="shrink-0 text-muted hover:text-ink hover:underline">
                    Clear saved password
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <Button type="submit" variant="primary" disabled={!isDirty || isTesting} busy={isSaving}>
              Save SMTP Settings
            </Button>
            <Button
              icon={PlugZap}
              disabled={isDirty || !settings.host || isSaving}
              busy={isTesting}
              title={isDirty ? 'Save your changes first' : 'Signs in to the server without sending anything'}
              onClick={test}
            >
              Test Connection
            </Button>
            <p role="status" className="min-w-0 flex-1 text-xs">
              {feedback && (
                <span className={cx('flex items-start gap-1.5 select-text', feedback.ok ? 'text-protected' : 'text-danger')}>
                  {feedback.ok ? (
                    <CircleCheck className="mt-px size-3.5 shrink-0" aria-hidden />
                  ) : (
                    <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden />
                  )}
                  <span className="min-w-0 break-words">{feedback.text}</span>
                </span>
              )}
            </p>
          </div>
          <p className="mt-3 flex items-start gap-1.5 text-[11px] leading-relaxed text-faint">
            <LockKeyhole className="mt-0.5 size-3 shrink-0" aria-hidden />
            Your SMTP password is encrypted using macOS Keychain (Electron safeStorage) and never stored in plaintext or
            included in exported reports.
          </p>
        </form>
      </Card>
    </div>
  );
}
