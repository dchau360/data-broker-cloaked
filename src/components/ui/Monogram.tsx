import { cx } from '../../lib/cx';

/** Stands in for a site icon: fetching real ones would tell the site that you are looking at it. */
export function Monogram({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cx(
        'grid size-8 shrink-0 place-items-center rounded-lg bg-white/6 text-xs font-semibold text-muted ring-1 ring-line ring-inset',
        className,
      )}
    >
      {(/[a-z0-9]/i.exec(name)?.[0] ?? '?').toUpperCase()}
    </span>
  );
}
