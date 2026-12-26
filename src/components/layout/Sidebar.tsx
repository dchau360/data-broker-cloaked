import { FileDown } from 'lucide-react';
import { primaryIdentifier } from '../../../core/exposure';
import { useApp } from '../../context/AppContext';
import { BUSY, useActions } from '../../context/useActions';
import { cx } from '../../lib/cx';
import { scoreTone } from '../../lib/format';
import { NAV_SECTIONS, type NavItem } from '../../lib/navigation';
import { BrandMark } from '../ui/BrandMark';
import { Button, IconButton } from '../ui/Button';
import { Monogram } from '../ui/Monogram';

function NavButton({ item, collapsed }: { item: NavItem; collapsed: boolean }) {
  const { navigation, navigate, overview } = useApp();
  const isCurrent = navigation.route === item.route;
  const count = overview && item.badge ? item.badge.count(overview) : 0;
  const Icon = item.icon;
  return (
    <button
      type="button"
      onClick={() => navigate(item.route)}
      aria-current={isCurrent ? 'page' : undefined}
      aria-label={collapsed ? item.label : undefined}
      title={collapsed ? item.label : undefined}
      className={cx(
        'relative flex h-8.5 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px] font-medium transition-colors',
        collapsed && 'justify-center',
        isCurrent
          ? 'bg-accent/15 text-ink ring-1 ring-accent/25 ring-inset'
          : 'text-muted hover:bg-hover hover:text-ink',
      )}
    >
      <Icon className={cx('size-4 shrink-0', isCurrent && 'text-accent-soft')} aria-hidden />
      {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
      {count > 0 && item.badge && (
        <span
          aria-label={`${count} ${item.badge.noun}`}
          className={cx(
            'min-w-5 rounded-full px-1.5 text-center text-[11px] leading-5 font-semibold tabular-nums',
            item.badge.className,
            collapsed && 'absolute -top-1 -right-0.5 min-w-4 scale-85 bg-hover',
          )}
        >
          {count}
        </span>
      )}
    </button>
  );
}

export function Sidebar({ collapsed }: { collapsed: boolean }) {
  const { overview, profile, isBusy } = useApp();
  const { exportReport } = useActions();
  const score = overview?.privacyScore ?? 0;
  const tone = scoreTone(score);
  const profileLabel = (profile && primaryIdentifier(profile)?.value) ?? '';

  return (
    <nav
      aria-label="Main"
      className={cx(
        'flex shrink-0 flex-col border-r border-line bg-chrome transition-[width] duration-200',
        collapsed ? 'w-16' : 'w-[248px]',
      )}
    >
      <div className={cx('flex items-center gap-2.5 px-4 pt-4 pb-3', collapsed && 'justify-center px-0')}>
        <BrandMark className="size-7 shrink-0" />
        {!collapsed && (
          <>
            <span className="text-[17px] font-semibold tracking-tight">Cloaked</span>
            <span className="rounded-md bg-white/6 px-1.5 py-0.5 text-[10px] font-medium text-faint ring-1 ring-line ring-inset">
              Desktop
            </span>
          </>
        )}
      </div>

      <div className="flex-1 space-y-4 overflow-x-hidden overflow-y-auto px-3 py-2">
        {NAV_SECTIONS.map(({ title, items }) => (
          <div key={title}>
            {collapsed ? (
              <div className="mx-2 mb-2 h-px bg-line" />
            ) : (
              <h2 className="mb-1.5 px-2.5 text-[11px] font-medium text-faint">{title}</h2>
            )}
            <ul className="space-y-0.5">
              {items.map((item) => (
                <li key={item.route}>
                  <NavButton item={item} collapsed={collapsed} />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {collapsed ? (
        <div className="grid place-items-center border-t border-line py-3">
          <IconButton
            icon={FileDown}
            label="Export report"
            disabled={isBusy(BUSY.export)}
            onClick={() => void exportReport()}
          />
        </div>
      ) : (
        <div className="m-3 rounded-xl border border-line bg-card p-3">
          <div className="flex items-center gap-2.5">
            <Monogram name={profileLabel} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium" title={profileLabel}>
                {profile ? profileLabel : 'Loading…'}
              </p>
              <p className="text-[11px] text-faint">Protected profile</p>
            </div>
          </div>
          <div className="mt-3 flex items-center gap-2" title={tone.label}>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/8">
              <div className={cx('h-full rounded-full transition-[width] duration-700', tone.bar)} style={{ width: `${score}%` }} />
            </div>
            <span className="text-xs font-semibold tabular-nums" aria-label={`Privacy score ${score}`}>
              {overview ? score : '–'}
            </span>
          </div>
          <Button
            size="sm"
            icon={FileDown}
            className="mt-3 w-full"
            busy={isBusy(BUSY.export)}
            onClick={() => void exportReport()}
          >
            Export Report
          </Button>
        </div>
      )}
    </nav>
  );
}
