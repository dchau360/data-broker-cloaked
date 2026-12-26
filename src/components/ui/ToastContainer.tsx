import { CircleAlert, CircleCheck, Info, type LucideIcon, TriangleAlert, X } from 'lucide-react';
import { type ToastTone, useApp } from '../../context/AppContext';
import { cx } from '../../lib/cx';
import { IconButton } from './Button';

const TONES: Record<ToastTone, { icon: LucideIcon; color: string }> = {
  success: { icon: CircleCheck, color: 'text-protected' },
  info: { icon: Info, color: 'text-progress' },
  warning: { icon: TriangleAlert, color: 'text-warn' },
  error: { icon: CircleAlert, color: 'text-danger' },
};

export function ToastContainer() {
  const { toasts, dismissToast } = useApp();
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-5 bottom-5 z-60 flex w-85 flex-col gap-2">
      {toasts.map(({ id, tone, title, description }) => {
        const { icon: Icon, color } = TONES[tone];
        return (
          <div
            key={id}
            role={tone === 'error' ? 'alert' : undefined}
            className="pointer-events-auto flex animate-toast-in items-start gap-2.5 rounded-xl border border-line-strong bg-hover py-3 pr-2 pl-3.5 shadow-[0_12px_40px_-8px_rgb(0_0_0/0.7)]"
          >
            <Icon className={cx('mt-0.5 size-4 shrink-0', color)} aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-[13px] font-medium">{title}</p>
              {description && <p className="mt-0.5 text-xs break-words text-muted">{description}</p>}
            </div>
            <IconButton icon={X} label="Dismiss" onClick={() => dismissToast(id)} className="-mt-1" />
          </div>
        );
      })}
    </div>
  );
}
