import { X } from 'lucide-react';
import { type ReactNode, useId, useRef } from 'react';
import { cx } from '../../lib/cx';
import { useOverlay, usePresence } from '../../lib/hooks';
import { IconButton } from './Button';

interface ModalProps {
  open: boolean;
  onClose(): void;
  title: string;
  description?: string;
  /** Leaves out the visible header; `title` still names the dialog. */
  bare?: boolean;
  className?: string;
  children: ReactNode;
}

/** The content mounts on opening, so its state starts fresh each time. */
export function Modal({ open, onClose, title, description, bare, className, children }: ModalProps) {
  const isPresent = usePresence(open);
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlay(open, panelRef, onClose);
  if (!isPresent) return null;

  return (
    <div
      data-state={open ? 'open' : 'closed'}
      className={cx('no-drag fixed inset-0 z-50 flex justify-center p-6', bare ? 'items-start pt-[12vh]' : 'items-center')}
    >
      <div className="overlay-backdrop absolute inset-0 bg-black/60 backdrop-blur-[3px]" onClick={onClose} />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={bare ? undefined : titleId}
        aria-label={bare ? title : undefined}
        tabIndex={-1}
        className={cx(
          'overlay-modal relative flex max-h-full w-full flex-col overflow-hidden rounded-2xl border border-line-strong bg-card shadow-[0_24px_80px_-12px_rgb(0_0_0/0.8)] outline-none',
          className ?? 'max-w-xl',
        )}
      >
        {!bare && (
          <header className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
            <div>
              <h2 id={titleId} className="text-[15px] font-semibold">
                {title}
              </h2>
              {description && <p className="mt-0.5 text-xs text-faint">{description}</p>}
            </div>
            <IconButton icon={X} label="Close" onClick={onClose} className="-mt-1 -mr-1.5" />
          </header>
        )}
        {children}
      </div>
    </div>
  );
}
