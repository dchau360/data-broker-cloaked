import { ExternalLink, Eye, EyeOff, RefreshCw, Trash2, X } from 'lucide-react';
import { type FormEvent, type ReactNode, useState } from 'react';
import {
  ALIAS_CATEGORIES,
  ALIAS_STATUSES,
  type AliasStatus,
  type CloakedAlias,
  type UpdateAliasInput,
} from '../../../shared/types';
import { useApp } from '../../context/AppContext';
import { api } from '../../lib/api';
import { ALIAS_CATEGORY_LABELS, ALIAS_STATUS_STYLES, formatDate } from '../../lib/format';
import { useDraft } from '../../lib/hooks';
import { AliasStatusBadge, Badge } from '../ui/Badges';
import { Button, IconButton } from '../ui/Button';
import { CopyButton } from '../ui/CopyButton';
import { Field, Input, SegmentedControl, Select, TextArea } from '../ui/Fields';
import { Monogram } from '../ui/Monogram';
import { SettingRow } from '../ui/SettingRow';
import { DrawerSection, Fact, SlideOverDrawer } from '../ui/SlideOverDrawer';
import { TimeAgo } from '../ui/TimeAgo';
import { ToggleSwitch } from '../ui/ToggleSwitch';

const CATEGORY_OPTIONS = ALIAS_CATEGORIES.map((value) => ({ value, label: ALIAS_CATEGORY_LABELS[value] }));
const STATUS_OPTIONS = ALIAS_STATUSES.map((value) => ({ value, label: ALIAS_STATUS_STYLES[value].label }));
const STATUS_EFFECTS: Record<AliasStatus, string> = {
  active: 'Messages are forwarded to you as set below.',
  muted: 'Forwarding is paused. You can activate the alias again at any time.',
  burned: 'The alias is retired. Nothing reaches you through it anymore.',
};

function CredentialRow({ label, value, copyText = value, extra }: { label: string; value: string; copyText?: string; extra?: ReactNode }) {
  return (
    <li className="flex items-center gap-2 border-t border-line py-2 pr-1.5 pl-3 first:border-t-0">
      <span className="w-18 shrink-0 text-xs text-faint">{label}</span>
      <span className="min-w-0 flex-1 font-mono text-xs break-all select-text">{value}</span>
      {extra}
      <CopyButton iconOnly label={`Copy ${label.toLowerCase()}`} text={copyText} />
    </li>
  );
}

const editable = ({ label, category, website = '', notes = '' }: CloakedAlias) => ({ label, category, website, notes });

function DetailsForm({ alias }: { alias: CloakedAlias }) {
  const { isBusy, runAction, pushToast } = useApp();
  const { values, changes, isDirty, edit, reset, commit } = useDraft(editable(alias));
  const key = `alias-details:${alias.id}`;

  const save = (event: FormEvent) => {
    event.preventDefault();
    void runAction(key, async () => {
      const updated = await api.updateAlias(alias.id, changes);
      commit(editable(updated));
      pushToast({ tone: 'success', title: `${updated.label} updated` });
    });
  };

  return (
    <form onSubmit={save} className="space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Label">
          <Input required maxLength={300} value={values.label} onChange={(e) => edit({ label: e.target.value })} />
        </Field>
        <Field label="Category">
          <Select value={values.category} options={CATEGORY_OPTIONS} onChange={(category) => edit({ category })} className="w-full" />
        </Field>
      </div>
      <Field label="Website">
        <Input value={values.website} onChange={(e) => edit({ website: e.target.value })} placeholder="example.com" spellCheck={false} />
      </Field>
      <Field label="Notes">
        <TextArea
          rows={3}
          maxLength={5000}
          value={values.notes}
          onChange={(e) => edit({ notes: e.target.value })}
          placeholder="What you signed up for, renewal dates, reminders"
        />
      </Field>
      <div className="flex justify-end gap-2">
        {isDirty && (
          <Button variant="ghost" onClick={reset}>
            Reset
          </Button>
        )}
        <Button type="submit" disabled={!isDirty} busy={isBusy(key)}>
          Save changes
        </Button>
      </div>
    </form>
  );
}

function DeleteAlias({ alias, onDeleted }: { alias: CloakedAlias; onDeleted(): void }) {
  const { isBusy, runAction, pushToast } = useApp();
  const [isConfirming, setIsConfirming] = useState(false);
  const key = `alias-delete:${alias.id}`;
  const remove = () =>
    void runAction(key, async () => {
      await api.deleteAlias(alias.id);
      pushToast({ tone: 'success', title: `${alias.label} deleted`, description: `${alias.email} is gone for good.` });
      onDeleted();
    });

  if (!isConfirming) {
    return (
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs leading-relaxed text-faint">Burn an alias to stop its messages but keep the record.</p>
        <Button variant="danger" icon={Trash2} onClick={() => setIsConfirming(true)}>
          Delete alias
        </Button>
      </div>
    );
  }
  return (
    <div role="alert" className="rounded-xl bg-danger/8 p-4 ring-1 ring-danger/25 ring-inset">
      <p className="font-medium">Delete {alias.label} permanently?</p>
      <p className="mt-1 text-xs leading-relaxed text-muted">
        Its email, phone number and password are lost. Make sure you no longer need them to sign in.
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <Button autoFocus variant="ghost" onClick={() => setIsConfirming(false)}>
          Keep alias
        </Button>
        <Button variant="danger" icon={Trash2} busy={isBusy(key)} onClick={remove}>
          Delete permanently
        </Button>
      </div>
    </div>
  );
}

function AliasDetail({ alias, onClose }: { alias: CloakedAlias; onClose(): void }) {
  const { isBusy, runAction, pushToast } = useApp();
  const [isPasswordShown, setIsPasswordShown] = useState(false);
  const key = `alias:${alias.id}`;
  const busy = isBusy(key);

  const update = (input: UpdateAliasInput, toast?: { title: string; description: string }) =>
    void runAction(key, async () => {
      await api.updateAlias(alias.id, input);
      if (toast) pushToast({ tone: 'success', ...toast });
    });

  return (
    <>
      <header className="flex items-center gap-3 px-5 pt-5 pb-4">
        <Monogram name={alias.label} className="size-10 text-sm" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-base font-semibold">{alias.label}</h2>
          {alias.website ? (
            <a
              href={`https://${alias.website}`}
              target="_blank"
              rel="noreferrer"
              title="Open in your browser"
              className="inline-flex max-w-full items-center gap-1 text-xs text-muted hover:text-ink"
            >
              <span className="truncate">{alias.website}</span>
              <ExternalLink className="size-3 shrink-0" aria-hidden />
            </a>
          ) : (
            <p className="text-xs text-faint">No website</p>
          )}
        </div>
        <IconButton icon={X} label="Close" onClick={onClose} />
      </header>

      <div className="flex-1 overflow-y-auto">
        <div className="space-y-4 px-5 pt-1 pb-5">
          <div className="flex flex-wrap gap-1.5">
            <AliasStatusBadge status={alias.status} />
            <Badge className="bg-white/5 text-muted ring-white/10">{ALIAS_CATEGORY_LABELS[alias.category]}</Badge>
          </div>
          <dl className="grid grid-cols-4 gap-4">
            <Fact label="Forwarded">{alias.forwardedCount.toLocaleString('en-US')}</Fact>
            <Fact label="Blocked">{alias.blockedCount.toLocaleString('en-US')}</Fact>
            <Fact label="Last used">{alias.lastUsedAt ? <TimeAgo iso={alias.lastUsedAt} /> : 'Never'}</Fact>
            <Fact label="Created">{formatDate(alias.createdAt)}</Fact>
          </dl>
        </div>

        <DrawerSection
          title="Credentials"
          action={
            <Button
              size="sm"
              icon={RefreshCw}
              busy={busy}
              onClick={() =>
                update(
                  { regeneratePassword: true },
                  { title: 'New password generated', description: `Now change it on ${alias.website ?? 'the site'} too.` },
                )
              }
            >
              Regenerate Password
            </Button>
          }
        >
          <ul className="rounded-lg bg-card ring-1 ring-line ring-inset">
            <CredentialRow label="Email" value={alias.email} />
            <CredentialRow label="Phone" value={alias.phone} />
            <CredentialRow label="Username" value={alias.username} />
            <CredentialRow
              label="Password"
              value={isPasswordShown ? alias.password : '•'.repeat(16)}
              copyText={alias.password}
              extra={
                <IconButton
                  icon={isPasswordShown ? EyeOff : Eye}
                  label={isPasswordShown ? 'Hide password' : 'Show password'}
                  onClick={() => setIsPasswordShown(!isPasswordShown)}
                />
              }
            />
          </ul>
        </DrawerSection>

        <DrawerSection
          title="Status and forwarding"
          action={
            <SegmentedControl
              label="Status"
              value={alias.status}
              options={STATUS_OPTIONS}
              disabled={busy}
              onChange={(status) =>
                update(
                  { status },
                  { title: `${alias.label} is now ${status}`, description: STATUS_EFFECTS[status] },
                )
              }
            />
          }
        >
          <p className="mb-4 text-xs text-muted">{STATUS_EFFECTS[alias.status]}</p>
          <ul>
            <SettingRow
              title="Forward email"
              description="Send messages for this alias to your real inbox"
              control={
                <ToggleSwitch
                  label="Forward email"
                  checked={alias.forwardEmail}
                  disabled={busy}
                  onChange={(forwardEmail) => update({ forwardEmail })}
                />
              }
            />
            <SettingRow
              title="Forward SMS"
              description="Send texts to this number to your real phone"
              control={
                <ToggleSwitch
                  label="Forward SMS"
                  checked={alias.forwardSms}
                  disabled={busy}
                  onChange={(forwardSms) => update({ forwardSms })}
                />
              }
            />
          </ul>
        </DrawerSection>

        <DrawerSection title="Details">
          <DetailsForm alias={alias} />
        </DrawerSection>

        <DrawerSection title="Delete">
          <DeleteAlias alias={alias} onDeleted={onClose} />
        </DrawerSection>
      </div>
    </>
  );
}

/** Open for as long as there is an `alias`. */
export function AliasDrawer({ alias, onClose }: { alias: CloakedAlias | undefined; onClose(): void }) {
  // Keeps the last alias on screen while the drawer slides out, also after it was deleted.
  const [shown, setShown] = useState(alias);
  if (alias && alias !== shown) setShown(alias);

  return (
    <SlideOverDrawer open={alias !== undefined} onClose={onClose} label="Alias details">
      {shown && <AliasDetail key={shown.id} alias={shown} onClose={onClose} />}
    </SlideOverDrawer>
  );
}
