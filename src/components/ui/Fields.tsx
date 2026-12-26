import { ChevronDown, Search, X } from 'lucide-react';
import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from 'react';
import { cx } from '../../lib/cx';
import { IconButton } from './Button';

const CONTROL =
  'w-full rounded-lg border border-line-strong bg-app/60 text-[13px] text-ink placeholder:text-faint transition-colors hover:border-white/20 focus:border-accent focus:outline-none select-text';

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className={cx(CONTROL, 'h-8.5 px-3', className)} />;
}

export function SearchInput({
  value,
  onChange,
  label,
  placeholder,
  className,
}: {
  value: string;
  onChange(value: string): void;
  label: string;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={cx('relative', className)}>
      <Search className="pointer-events-none absolute top-2.5 left-3 size-3.5 text-faint" aria-hidden />
      <Input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label}
        spellCheck={false}
        className="pr-9 pl-8.5"
      />
      {value && (
        <IconButton icon={X} label="Clear search" onClick={() => onChange('')} className="absolute top-0.5 right-0.5" />
      )}
    </div>
  );
}

export function TextArea({ className, ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea {...props} className={cx(CONTROL, 'resize-none px-3 py-2 leading-relaxed', className)} />;
}

interface SelectProps<T extends string> extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value' | 'onChange'> {
  value: T;
  options: readonly { value: T; label: string }[];
  onChange(value: NoInfer<T>): void;
}

export function Select<T extends string>({ value, options, onChange, className, ...props }: SelectProps<T>) {
  return (
    <span className={cx('relative inline-flex', className)}>
      <select
        {...props}
        value={value}
        onChange={(event) => onChange(event.target.value as T)}
        className={cx(CONTROL, 'h-8.5 appearance-none pr-8 pl-3')}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value} className="bg-card">
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute top-2.5 right-2.5 size-3.5 text-faint" aria-hidden />
    </span>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-muted">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-faint">{hint}</span>}
    </label>
  );
}

export function SegmentedControl<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange(value: NoInfer<T>): void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-lg bg-app/70 p-0.5 ring-1 ring-line ring-inset">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          disabled={disabled}
          aria-pressed={option.value === value}
          onClick={() => option.value !== value && onChange(option.value)}
          className={cx(
            'h-6.5 rounded-md px-2.5 text-xs font-medium transition-colors disabled:opacity-50',
            option.value === value ? 'bg-white/12 text-ink' : 'text-faint hover:text-ink',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
