import { Eye, EyeOff, Plus, RefreshCw } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { ALIAS_CATEGORIES, type AliasCategory, type AliasCredentials } from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api, errorMessage } from '../../lib/api';
import { ALIAS_CATEGORY_LABELS } from '../../lib/format';
import { Button, IconButton } from '../ui/Button';
import { Field, Input, Select, TextArea } from '../ui/Fields';
import { Modal } from '../ui/Modal';
import { ToggleSwitch } from '../ui/ToggleSwitch';

const CATEGORY_OPTIONS = ALIAS_CATEGORIES.map((value) => ({ value, label: ALIAS_CATEGORY_LABELS[value] }));

function CreateAliasForm({ onClose, onCreated }: { onClose(): void; onCreated(aliasId: string): void }) {
  const { pushToast } = useApp();
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<AliasCategory>('other');
  const [website, setWebsite] = useState('');
  const [notes, setNotes] = useState('');
  const [forwardEmail, setForwardEmail] = useState(true);
  const [forwardSms, setForwardSms] = useState(true);
  const [generated, setGenerated] = useState<AliasCredentials>();
  /** Credentials typed by hand; they win over the generated ones until left empty. */
  const [overrides, setOverrides] = useState<Partial<AliasCredentials>>({});
  const [isPasswordShown, setIsPasswordShown] = useState(true);
  const [error, setError] = useState<string>();
  const [isSaving, setIsSaving] = useState(false);

  // Only the email depends on the label, so the other credentials stay put while it is typed.
  useEffect(() => {
    let isCurrent = true;
    api.generateAliasCredentials(label).then(
      (next) => isCurrent && setGenerated((current) => (current ? { ...current, email: next.email } : next)),
      (cause: unknown) => isCurrent && setError(errorMessage(cause)),
    );
    return () => {
      isCurrent = false;
    };
  }, [label]);

  const regenerate = async () => {
    try {
      setGenerated(await api.generateAliasCredentials(label));
      setOverrides({});
      setError(undefined);
    } catch (cause) {
      setError(errorMessage(cause));
    }
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!generated) return;
    setIsSaving(true);
    setError(undefined);
    try {
      const alias = await api.createAlias({
        label,
        category,
        website: website.trim() || undefined,
        notes: notes.trim() || undefined,
        forwardEmail,
        forwardSms,
        email: overrides.email?.trim() || generated.email,
        phone: overrides.phone?.trim() || generated.phone,
        username: overrides.username?.trim() || generated.username,
        password: overrides.password || generated.password,
      });
      pushToast({ tone: 'success', title: `${alias.label} identity created`, description: alias.email });
      onClose();
      onCreated(alias.id);
    } catch (cause) {
      setError(errorMessage(cause));
      setIsSaving(false);
    }
  };

  const credential = (key: keyof AliasCredentials) => ({
    value: overrides[key] ?? generated?.[key] ?? '',
    placeholder: generated?.[key],
    onChange: (event: { target: { value: string } }) => setOverrides({ ...overrides, [key]: event.target.value }),
    spellCheck: false,
    autoComplete: 'off',
    className: 'font-mono text-xs',
  });

  return (
    <form onSubmit={(event) => void submit(event)} className="flex min-h-0 flex-col">
      <div className="space-y-4 overflow-y-auto p-5">
        <div className="grid grid-cols-3 gap-3">
          <Field label="Label">
            <Input
              data-autofocus
              required
              maxLength={300}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Netflix"
            />
          </Field>
          <Field label="Category">
            <Select value={category} options={CATEGORY_OPTIONS} onChange={setCategory} className="w-full" />
          </Field>
          <Field label="Website (optional)">
            <Input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="netflix.com" spellCheck={false} />
          </Field>
        </div>

        <section aria-label="Credentials" className="rounded-xl bg-accent/6 p-4 ring-1 ring-accent/20 ring-inset">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-[13px] font-semibold">Generated credentials</h3>
              <p className="mt-0.5 text-xs text-faint">Saved exactly as shown. Edit any of them to use your own.</p>
            </div>
            <Button size="sm" icon={RefreshCw} onClick={() => void regenerate()}>
              Regenerate
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Email">
              <Input type="email" {...credential('email')} />
            </Field>
            <Field label="Phone">
              <Input type="tel" {...credential('phone')} />
            </Field>
            <Field label="Username">
              <Input minLength={3} maxLength={64} {...credential('username')} />
            </Field>
            <div className="relative">
              <Field label="Password">
                <Input
                  minLength={8}
                  maxLength={256}
                  {...credential('password')}
                  type={isPasswordShown ? 'text' : 'password'}
                  className="pr-9 font-mono text-xs"
                />
              </Field>
              <IconButton
                icon={isPasswordShown ? EyeOff : Eye}
                label={isPasswordShown ? 'Hide password' : 'Show password'}
                onClick={() => setIsPasswordShown(!isPasswordShown)}
                className="absolute right-0.5 bottom-0.5"
              />
            </div>
          </div>
        </section>

        <div className="grid grid-cols-2 gap-3">
          {[
            { title: 'Forward email', checked: forwardEmail, onChange: setForwardEmail },
            { title: 'Forward SMS', checked: forwardSms, onChange: setForwardSms },
          ].map(({ title, checked, onChange }) => (
            <div key={title} className="flex items-center justify-between rounded-lg bg-white/3 px-3 py-2.5 ring-1 ring-line ring-inset">
              <span className="text-[13px] font-medium">{title}</span>
              <ToggleSwitch label={title} checked={checked} onChange={onChange} />
            </div>
          ))}
        </div>
        <Field label="Notes (optional)">
          <TextArea rows={2} maxLength={5000} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
        {error && (
          <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger ring-1 ring-danger/25 ring-inset">
            {error}
          </p>
        )}
      </div>
      <footer className="flex justify-end gap-2 border-t border-line px-5 py-3.5">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" icon={Plus} busy={isSaving} disabled={!generated}>
          Create identity
        </Button>
      </footer>
    </form>
  );
}

export function CreateAliasModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose(): void;
  onCreated(aliasId: string): void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New cloaked identity"
      description="One email, phone number and login for one company, so a leak never reaches the real you."
      className="max-w-2xl"
    >
      <CreateAliasForm onClose={onClose} onCreated={onCreated} />
    </Modal>
  );
}
