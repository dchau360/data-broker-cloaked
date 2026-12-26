import { cx } from '../../lib/cx';

/** One choice in a row of filters, with the number of items it would list. */
export function FilterTab({
  label,
  count,
  dot,
  selected,
  highlight = false,
  onSelect,
}: {
  label: string;
  count?: number;
  dot?: string;
  selected: boolean;
  /** Makes a filter stand out that lists something for the user to do. */
  highlight?: boolean;
  onSelect(): void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cx(
        'flex h-7.5 items-center gap-1.5 rounded-lg px-1.5 text-xs font-medium whitespace-nowrap ring-1 transition-colors ring-inset',
        selected
          ? 'bg-accent/18 text-ink ring-accent/40'
          : highlight
            ? 'bg-accent/8 text-accent-soft ring-accent/30 hover:bg-accent/15 hover:text-ink'
            : 'text-muted ring-transparent hover:bg-hover hover:text-ink',
      )}
    >
      {dot && <span className={cx('size-1.5 rounded-full', dot)} />}
      {label}
      {count !== undefined && <span className={cx('tabular-nums', !highlight && 'text-faint')}>{count}</span>}
    </button>
  );
}
