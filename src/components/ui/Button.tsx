import { LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes } from 'react';
import { cx } from '../../lib/cx';

const VARIANTS = {
  primary:
    'bg-accent-fill text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.18),0_4px_16px_-6px_rgb(124_92_255/0.7)] hover:bg-accent',
  secondary: 'bg-white/6 text-ink ring-1 ring-inset ring-line-strong hover:bg-white/10',
  ghost: 'text-muted hover:bg-white/6 hover:text-ink',
  warn: 'bg-warn/12 text-warn ring-1 ring-inset ring-warn/30 hover:bg-warn/20',
  danger: 'bg-danger/12 text-danger ring-1 ring-inset ring-danger/30 hover:bg-danger/20',
};
const SIZES = { sm: 'h-7 px-2.5 text-xs', md: 'h-8.5 px-3.5 text-[13px]' };

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  icon?: LucideIcon;
  busy?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  busy = false,
  disabled,
  className,
  children,
  ...props
}: ButtonProps) {
  const LeadingIcon = busy ? LoaderCircle : Icon;
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg font-medium whitespace-nowrap transition-colors disabled:opacity-45',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
    >
      {LeadingIcon && <LeadingIcon className={cx('size-3.5 shrink-0', busy && 'animate-spin')} aria-hidden />}
      {children}
    </button>
  );
}

export function IconButton({
  icon: Icon,
  label,
  className,
  ...props
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & { icon: LucideIcon; label: string }) {
  return (
    <button
      type="button"
      {...props}
      aria-label={label}
      title={label}
      className={cx(
        'grid size-7.5 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-white/8 hover:text-ink',
        className,
      )}
    >
      <Icon className="size-4" aria-hidden />
    </button>
  );
}
