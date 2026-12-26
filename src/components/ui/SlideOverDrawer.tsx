import { type ReactNode, useRef } from 'react';
import { useOverlay, usePresence } from '../../lib/hooks';

/** Right-hand panel over the current view. The content brings its own header and close button. */
export function SlideOverDrawer({
  open,
  onClose,
  label,
  children,
}: {
  open: boolean;
  onClose(): void;
  label: string;
  children: ReactNode;
}) {
  const isPresent = usePresence(open);
  const panelRef = useRef<HTMLElement>(null);
  useOverlay(open, panelRef, onClose);
  if (!isPresent) return null;

  return (
    <div data-state={open ? 'open' : 'closed'} className="no-drag fixed inset-0 z-40">
      <div className="overlay-backdrop absolute inset-0 bg-black/50" onClick={onClose} />
      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        className="overlay-drawer absolute inset-y-0 right-0 flex w-[560px] max-w-[92vw] flex-col border-l border-line-strong bg-chrome shadow-[-24px_0_64px_-16px_rgb(0_0_0/0.7)] outline-none"
      >
        {children}
      </aside>
    </div>
  );
}

/** A titled block of drawer content. */
export function DrawerSection({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="border-t border-line px-5 py-5">
      <div className="mb-3 flex min-h-7 items-center justify-between">
        <h3 className="text-[13px] font-semibold">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** One entry of a `<dl>`. */
export function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] text-faint">{label}</dt>
      <dd className="mt-0.5 text-[13px] font-medium tabular-nums">{children}</dd>
    </div>
  );
}
