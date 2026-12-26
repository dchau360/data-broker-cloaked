import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { Button } from './Button';

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <section className={cx('rounded-xl border border-line bg-card p-5', className)}>{children}</section>;
}

export function CardHeader({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return (
    <header className="mb-4 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-faint">{subtitle}</p>}
      </div>
      {action}
    </header>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center px-6 py-12 text-center">
      <span className="mb-3 grid size-11 place-items-center rounded-xl bg-white/5 text-muted ring-1 ring-line ring-inset">
        <Icon className="size-5" aria-hidden />
      </span>
      <p className="text-sm font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-sm text-xs leading-relaxed text-faint">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/** What a view shows until its first data arrives. */
export function LoadState({ error, onRetry }: { error?: string; onRetry(): void }) {
  return error ? (
    <div role="alert" className="flex flex-col items-center gap-3 py-24 text-center">
      <p className="text-sm font-semibold">Your data could not be loaded</p>
      <p className="max-w-md text-xs text-faint select-text">{error}</p>
      <Button onClick={onRetry}>Try again</Button>
    </div>
  ) : (
    <div role="status" className="grid animate-pulse gap-4" aria-label="Loading">
      <div className="h-44 rounded-xl bg-card" />
      <div className="h-72 rounded-xl bg-card" />
    </div>
  );
}
