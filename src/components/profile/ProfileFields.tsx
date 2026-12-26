import { Eye, EyeOff, Lock, ShieldCheck, X } from 'lucide-react';
import { useId, useState } from 'react';
import { US_STATE_CODES } from '../../../shared/types';
import { cx } from '../../lib/cx';
import { PrivateInfoGuidance } from '../brokers/PrivateInfoGuidance';
import { Badge } from '../ui/Badges';
import { Button, IconButton } from '../ui/Button';
import { Field, Input, Select } from '../ui/Fields';
import { ListEditor } from '../ui/ListEditor';
import { LISTS, type ListKey, type ProfileForm } from './useProfileForm';

function ProfileList({ form, name }: { form: ProfileForm; name: ListKey }) {
  const { check: _check, ...config } = LISTS[name];
  const { values, edit, texts, setText, errors, add } = form;
  return (
    <ListEditor
      {...config}
      items={values[name]}
      onRemove={(item) => edit({ [name]: values[name].filter((other) => other !== item) })}
      text={texts[name] ?? ''}
      onText={(text) => setText(name, text)}
      onAdd={() => add(name)}
      error={errors[name]}
      renderExtra={
        name === 'addresses'
          ? (item, index) =>
              index === 0 ? (
                <Badge className="bg-protected/10 text-protected ring-protected/25">#1 Current Address</Badge>
              ) : (
                <>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => edit({ addresses: [item, ...values.addresses.filter((other) => other !== item)] })}
                  >
                    Make current
                  </Button>
                  <Badge className="bg-white/5 text-muted ring-white/10">#{index + 1} Previous</Badge>
                </>
              )
          : undefined
      }
    />
  );
}

/** Everything except the private details. No single field is required. */
export function ProfileFields({ form }: { form: ProfileForm }) {
  const { values, edit } = form;
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-4">
        <Field label="Full name">
          <Input maxLength={300} value={values.fullName} onChange={(e) => edit({ fullName: e.target.value })} />
        </Field>
        <Field label="Date of birth (optional)">
          <Input
            type="date"
            min="1900-01-01"
            max={new Date().toISOString().slice(0, 10)}
            value={values.dob}
            onChange={(e) => edit({ dob: e.target.value })}
            className="tabular-nums"
          />
        </Field>
      </div>
      <ProfileList form={form} name="addresses" />
      <div className="grid grid-cols-2 items-start gap-x-4 gap-y-5">
        <ProfileList form={form} name="phones" />
        <ProfileList form={form} name="emails" />
        <ProfileList form={form} name="relatives" />
        <ProfileList form={form} name="employers" />
        <ProfileList form={form} name="formerNames" />
      </div>
    </div>
  );
}

/** Four characters, hidden until the eye button is pressed. */
function Last4Input({
  label,
  prefix,
  value,
  onChange,
  digitsOnly = false,
}: {
  label: string;
  /** Stands for the part that is never asked for. */
  prefix?: string;
  value: string;
  onChange(value: string): void;
  digitsOnly?: boolean;
}) {
  const [isShown, setIsShown] = useState(false);
  const errorId = useId();
  const isIncomplete = value.length > 0 && value.length < 4;
  const kind = digitsOnly ? 'digits' : 'letters or digits';
  return (
    <div>
      <div className="flex items-center gap-1">
        <div className="relative min-w-0 flex-1">
          {prefix && (
            <span aria-hidden className="pointer-events-none absolute top-2 left-3 font-mono text-[13px] text-faint">
              {prefix}
            </span>
          )}
          <Input
            type={isShown ? 'text' : 'password'}
            inputMode={digitsOnly ? 'numeric' : undefined}
            autoComplete="off"
            spellCheck={false}
            aria-label={label}
            aria-invalid={isIncomplete}
            aria-describedby={isIncomplete ? errorId : undefined}
            placeholder="Last 4"
            minLength={4}
            maxLength={4}
            value={value}
            onChange={(event) =>
              onChange(event.target.value.toUpperCase().replace(digitsOnly ? /\D/g : /[^A-Z0-9]/g, ''))
            }
            className={cx('font-mono', prefix && 'pl-[74px]')}
          />
        </div>
        <IconButton
          icon={isShown ? EyeOff : Eye}
          label={`${isShown ? 'Hide' : 'Show'} ${label}`}
          aria-pressed={isShown}
          onClick={() => setIsShown((shown) => !shown)}
        />
      </div>
      {isIncomplete && (
        <p id={errorId} className="mt-1 text-[11px] text-danger">
          Enter all 4 {kind}, or clear the field.
        </p>
      )}
    </div>
  );
}

const STATE_OPTIONS = [{ value: '', label: 'State' }, ...US_STATE_CODES.map((code) => ({ value: code as string, label: code }))];

export const LocalOnlyBadge = () => (
  <Badge className="bg-warn/10 text-warn ring-warn/25">
    <Lock className="size-3" aria-hidden />
    Optional · Local Only
  </Badge>
);

/** SSN and driver's license digits. */
export function PrivateInfoFields({ form: { values, edit } }: { form: ProfileForm }) {
  const { ssnLast4 = '', driversLicenseState = '', driversLicenseLast4 = '' } = values;
  return (
    <div className="space-y-4">
      <p className="flex gap-2.5 rounded-lg bg-white/3 p-3 text-xs leading-relaxed text-muted ring-1 ring-line ring-inset">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-protected" aria-hidden />
        <span>
          Kept only in the local database, which other accounts on this computer cannot read (0600 permissions). Never
          put into opt-out letters, and redacted by default in reports and for AI assistants. Scans do not need it:
          leave it empty unless you want it at hand for a broker that asks.
        </span>
      </p>
      <PrivateInfoGuidance variant="profile" />
      <div className="grid grid-cols-2 items-start gap-4">
        <div role="group" aria-label="Social Security number">
          <div className="mb-1.5 flex h-5 items-center justify-between">
            <span className="text-xs font-medium text-muted">SSN (last 4 digits)</span>
            {ssnLast4 && (
              <Button size="sm" variant="ghost" icon={X} className="h-5 px-1.5" onClick={() => edit({ ssnLast4: '' })}>
                Clear
              </Button>
            )}
          </div>
          <Last4Input
            label="SSN last 4 digits"
            prefix="•••-••-"
            digitsOnly
            value={ssnLast4}
            onChange={(value) => edit({ ssnLast4: value })}
          />
        </div>
        <div role="group" aria-label="Driver’s license">
          <div className="mb-1.5 flex h-5 items-center justify-between">
            <span className="text-xs font-medium text-muted">Driver’s license (state and last 4)</span>
            {(driversLicenseState || driversLicenseLast4) && (
              <Button
                size="sm"
                variant="ghost"
                icon={X}
                className="h-5 px-1.5"
                onClick={() => edit({ driversLicenseState: '', driversLicenseLast4: '' })}
              >
                Clear
              </Button>
            )}
          </div>
          <div className="flex gap-2">
            <Select
              aria-label="Driver’s license state"
              value={driversLicenseState}
              options={STATE_OPTIONS}
              onChange={(value) => edit({ driversLicenseState: value })}
              className="w-21 shrink-0 self-start"
            />
            <div className="min-w-0 flex-1">
              <Last4Input
                label="Driver’s license last 4 characters"
                value={driversLicenseLast4}
                onChange={(value) => edit({ driversLicenseLast4: value })}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
