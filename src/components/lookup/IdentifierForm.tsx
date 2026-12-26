import { Search } from 'lucide-react';
import { type FormEvent, type ReactNode, useId, useState } from 'react';
import { LOOKUP_KINDS, type LookupKind } from '../../../shared/types';
import { cx } from '../../lib/cx';
import { LOOKUP_INFO } from '../../lib/identifiers';
import { Button } from '../ui/Button';
import { Input } from '../ui/Fields';

/** Picks one kind of identifier and takes one value of it. */
export function IdentifierForm({
  initial,
  submitLabel,
  busy,
  onSubmit,
  children,
}: {
  initial?: { kind: LookupKind; value: string };
  submitLabel: string;
  busy: boolean;
  /** Called with a value that passed the check for its kind. */
  onSubmit(kind: LookupKind, value: string): void;
  /** Options below the input. */
  children?: ReactNode;
}) {
  const [kind, setKind] = useState<LookupKind>(initial?.kind ?? 'phone');
  const [value, setValue] = useState(initial?.value ?? '');
  const [error, setError] = useState<string>();
  const errorId = useId();
  const { label, noun, inputProps, check } = LOOKUP_INFO[kind];

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const text = value.trim();
    const problem = text ? check?.(text) : `Enter ${/^[aeiou]/.test(noun) ? 'an' : 'a'} ${noun}.`;
    setError(problem);
    if (!problem) onSubmit(kind, text);
  };

  return (
    // The checks here say more than the browser's own.
    <form noValidate onSubmit={submit}>
      <div role="group" aria-label="What to search for" className="flex flex-wrap gap-2">
        {LOOKUP_KINDS.map((option) => {
          const { label: optionLabel, icon: Icon } = LOOKUP_INFO[option];
          const isSelected = option === kind;
          return (
            <button
              key={option}
              type="button"
              aria-pressed={isSelected}
              onClick={() => {
                if (isSelected) return;
                setKind(option);
                setValue('');
                setError(undefined);
              }}
              className={cx(
                'flex h-8.5 items-center gap-2 rounded-full px-3.5 text-xs font-medium ring-1 transition-colors ring-inset',
                isSelected ? 'bg-accent/20 text-ink ring-accent/50' : 'bg-white/4 text-muted ring-line-strong hover:bg-white/8 hover:text-ink',
              )}
            >
              <Icon className={cx('size-3.5', isSelected && 'text-accent-soft')} aria-hidden />
              {optionLabel}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex gap-2">
        <Input
          key={kind}
          maxLength={300}
          spellCheck={false}
          autoComplete="off"
          {...inputProps}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setError(undefined);
          }}
          aria-label={label}
          aria-invalid={error !== undefined}
          aria-describedby={error ? errorId : undefined}
          className="h-10 text-sm"
        />
        <Button type="submit" variant="primary" icon={Search} busy={busy} className="h-10 px-4">
          {submitLabel}
        </Button>
      </div>
      {error && (
        <p id={errorId} role="alert" className="mt-1.5 text-xs text-danger">
          {error}
        </p>
      )}
      {children}
    </form>
  );
}
