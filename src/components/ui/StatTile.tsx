import type { LucideIcon } from 'lucide-react';
import { cx } from '../../lib/cx';

export interface Stat {
  label: string;
  value: number;
  hint: string;
  icon: LucideIcon;
  /** Tailwind classes for the icon. */
  tone: string;
}

export function StatRow({ stats }: { stats: Stat[] }) {
  return (
    <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {stats.map(({ label, value, hint, icon: Icon, tone }) => (
        <div key={label} className="rounded-xl border border-line bg-card p-4">
          <dt className="flex items-center gap-2">
            <span className={cx('grid size-7 shrink-0 place-items-center rounded-lg', tone)}>
              <Icon className="size-3.5" aria-hidden />
            </span>
            <span className="truncate text-xs font-medium text-muted">{label}</span>
          </dt>
          <dd className="mt-3 text-[28px] leading-none font-semibold tracking-tight tabular-nums">
            {value.toLocaleString('en-US')}
          </dd>
          <dd className="mt-1.5 truncate text-[11px] text-faint tabular-nums" title={hint}>
            {hint}
          </dd>
        </div>
      ))}
    </dl>
  );
}
